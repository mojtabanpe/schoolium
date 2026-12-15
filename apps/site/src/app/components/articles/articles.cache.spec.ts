import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
import { SsrCache } from '../../core/ssr-cache';
import { ArticlesComponent } from './articles';

describe('ArticlesComponent cache', () => {
  it('shows demo fallback when cached list is empty on demo profile', () => {
    const cache = {
      peek: () => [] as { title: string; body: string }[],
      resolve: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [ArticlesComponent],
      providers: [
        { provide: SsrCache, useValue: cache },
        {
          provide: SiteProfileService,
          useValue: { isDemoProfile: true },
        },
        SiteHomeSectionsService,
        { provide: DOCUMENT, useValue: document },
      ],
    });

    const fixture = TestBed.createComponent(ArticlesComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('یادداشت نمونه ۱');
  });
});
