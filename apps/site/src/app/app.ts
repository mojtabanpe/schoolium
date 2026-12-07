import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PromoModalComponent } from './components/promo-modal/promo-modal';
import { SeoService } from './core/seo.service';

@Component({
  imports: [RouterOutlet, PromoModalComponent],
  selector: 'gam-app-root',
  template: '<router-outlet /><gam-promo-modal />',
})
export class App {
  constructor() {
    inject(SeoService).init();
  }
}
