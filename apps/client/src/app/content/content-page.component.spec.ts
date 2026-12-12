import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ContentPageComponent } from './content-page.component';
import { CONTENT_PAGES } from './pages.generated';

describe('ContentPageComponent CTA links', () => {
  it('sends every contact link to the request form, never to a bare "/"', async () => {
    TestBed.configureTestingModule({
      imports: [ContentPageComponent],
      providers: [provideRouter([])],
    });
    for (const page of CONTENT_PAGES) {
      const fixture = TestBed.createComponent(ContentPageComponent);
      fixture.componentRef.setInput('page', page);
      await fixture.whenStable();
      const links = Array.from<HTMLAnchorElement>(
        fixture.nativeElement.querySelectorAll('article a'),
      );
      for (const a of links) expect(a.getAttribute('href')).not.toBe('/');
      expect(fixture.nativeElement.innerHTML).toContain('href="/?request=1"');
    }
  });
});
