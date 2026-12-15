import { Injectable, computed, signal } from '@angular/core';

export type HomeSectionId =
  | 'slider'
  | 'levels'
  | 'news'
  | 'facilities'
  | 'timeline'
  | 'honors'
  | 'staff'
  | 'articles'
  | 'contact';

@Injectable({ providedIn: 'root' })
export class SiteHomeSectionsService {
  private readonly visible = signal<Partial<Record<HomeSectionId, boolean>>>(
    {},
  );

  /** Demo profile treats unset sections as visible for menu fallbacks. */
  readonly snapshot = computed(() => ({ ...this.visible() }));

  setSection(id: HomeSectionId, shown: boolean): void {
    this.visible.update((map) => {
      if (map[id] === shown) return map;
      return { ...map, [id]: shown };
    });
  }

  isShown(id: HomeSectionId, demoDefault = false): boolean {
    const v = this.visible()[id];
    if (v !== undefined) return v;
    return demoDefault;
  }
}
