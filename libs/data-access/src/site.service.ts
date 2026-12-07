import { inject, Injectable } from '@angular/core';
import type {
  PublicNews,
  PublicSite,
  SchoolNews,
  SchoolNewsInput,
  SiteSettings,
  SiteSettingsInput,
} from '@schoolium/shared/types';
import { ApiClient } from './api-client';

/** Unauthenticated, read-only endpoints used by the public school site. */
@Injectable({ providedIn: 'root' })
export class PublicSiteService {
  private readonly api = inject(ApiClient);

  site(subdomain: string) {
    return this.api.get<PublicSite>(
      `/public/sites/${encodeURIComponent(subdomain)}`,
    );
  }

  news(subdomain: string, limit?: number) {
    const q = limit ? `?limit=${limit}` : '';
    return this.api.get<PublicNews[]>(
      `/public/sites/${encodeURIComponent(subdomain)}/news${q}`,
    );
  }

  newsItem(subdomain: string, id: string) {
    return this.api.get<PublicNews>(
      `/public/sites/${encodeURIComponent(subdomain)}/news/${encodeURIComponent(id)}`,
    );
  }
}

/** School-admin endpoints (site settings and news) for the dashboard. */
@Injectable({ providedIn: 'root' })
export class SchoolSiteService {
  private readonly api = inject(ApiClient);

  getSettings(schoolId: string) {
    return this.api.get<SiteSettings>(`/schools/${schoolId}/site`);
  }

  saveSettings(schoolId: string, input: SiteSettingsInput) {
    return this.api.put<SiteSettings, SiteSettingsInput>(
      `/schools/${schoolId}/site`,
      input,
    );
  }

  listNews(schoolId: string) {
    return this.api.get<SchoolNews[]>(`/schools/${schoolId}/news`);
  }

  createNews(schoolId: string, input: SchoolNewsInput) {
    return this.api.post<SchoolNews, SchoolNewsInput>(
      `/schools/${schoolId}/news`,
      input,
    );
  }

  updateNews(schoolId: string, id: string, input: Partial<SchoolNewsInput>) {
    return this.api.patch<SchoolNews, Partial<SchoolNewsInput>>(
      `/schools/${schoolId}/news/${id}`,
      input,
    );
  }

  removeNews(schoolId: string, id: string) {
    return this.api.delete<{ deleted: boolean }>(
      `/schools/${schoolId}/news/${id}`,
    );
  }
}
