import { afterNextRender, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AdtraceService } from './core/services/adtrace.service';
import { PwaUpdateService } from './core/services/pwa-update.service';

@Component({
  imports: [RouterOutlet],
  selector: 'gam-dash-root',
  templateUrl: './app.html',
})
export class App {
  private readonly adtrace = inject(AdtraceService);
  private readonly pwaUpdate = inject(PwaUpdateService);

  constructor() {
    afterNextRender(() => {
      void this.adtrace.init();
      this.pwaUpdate.init();
    });
  }
}
