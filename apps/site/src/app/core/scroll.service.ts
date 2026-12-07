import { Injectable, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';

@Injectable({ providedIn: 'root' })
export class ScrollService {
  private router = inject(Router);
  private document = inject(DOCUMENT);

  /** Scrolls to a home-page section; navigates home first when on another page. */
  scrollTo(target: string): void {
    const onHome = this.router.url.split(/[#?]/)[0] === '/';

    if (target === 'hero') {
      if (onHome) {
        this.document.defaultView?.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        void this.router.navigate(['/']).then(() => {
          this.document.defaultView?.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
      return;
    }

    if (onHome) {
      this.document
        .getElementById(target)
        ?.scrollIntoView({ behavior: 'smooth' });
    } else {
      this.router.navigate(['/'], { fragment: target });
    }
  }
}
