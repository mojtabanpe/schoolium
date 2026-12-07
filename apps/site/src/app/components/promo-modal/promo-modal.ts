import { Component, inject, signal, afterNextRender } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SitePromo } from '@schoolium/models';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';
import { isExternalLink, linkFragment, linkPath } from '../../core/site-link';

const STORAGE_KEY = 'gam_seen_promos';
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // a month

/** SsrCache key for the active promo. */
const KEY = 'promos.active';

/** promoId -> epoch ms the visitor dismissed it */
type SeenMap = Record<string, number>;

@Component({
  selector: 'gam-promo-modal',
  templateUrl: './promo-modal.html',
  styleUrl: './promo-modal.scss',
  imports: [RouterLink],
})
export class PromoModalComponent {
  private readonly cache = inject(SsrCache);

  promo = signal<SitePromo | null>(null);

  isExternal = isExternalLink;
  routerPath = linkPath;
  fragment = linkFragment;

  close(): void {
    const current = this.promo();
    if (current) this.markSeen(current.id);
    this.promo.set(null);
  }

  constructor() {
    if (this.cache.isServer) {
      // fetch on the server only to warm the TransferState; the modal itself
      // must never be part of the prerendered HTML
      void this.cache.resolve(KEY, () => this.fetchPromo());
      return;
    }
    // show after the first render: the server HTML has no modal, and setting
    // the signal earlier would break hydration
    afterNextRender(() => void this.load());
  }

  private async load(): Promise<void> {
    const promo = await this.cache.resolve(KEY, () => this.fetchPromo());
    if (promo && !this.hasSeen(promo.id)) {
      this.promo.set(promo);
    }
  }

  private async fetchPromo(): Promise<SitePromo | null> {
    const now = new Date().toISOString();
    const { data } = await database
      .from('site_promos')
      .select('*')
      .eq('is_active', true)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gte.${now}`)
      .order('created_at', { ascending: false })
      .limit(1);

    return ((data ?? []) as SitePromo[])[0] ?? null;
  }

  private readSeen(): SeenMap {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as SeenMap;

      // drop entries older than a month so the map never grows unbounded
      const cutoff = Date.now() - RETENTION_MS;
      const fresh: SeenMap = {};
      for (const [id, seenAt] of Object.entries(parsed)) {
        if (typeof seenAt === 'number' && seenAt > cutoff) fresh[id] = seenAt;
      }
      if (Object.keys(fresh).length !== Object.keys(parsed).length) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      }
      return fresh;
    } catch {
      return {};
    }
  }

  private hasSeen(id: string): boolean {
    return id in this.readSeen();
  }

  private markSeen(id: string): void {
    try {
      const seen = this.readSeen();
      seen[id] = Date.now();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seen));
    } catch {
      // private mode or storage full — showing the promo again is harmless
    }
  }
}
