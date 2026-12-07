import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
} from '@angular/core';
import { AppIcon } from '@schoolium/ui';
import { SiteStore } from '../../core/site.store';

@Component({
  selector: 'app-contact-page',
  standalone: true,
  imports: [AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let site = store.site()!;
    <section class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 class="text-2xl font-bold">تماس با ما</h1>
      @if (site.phone || site.address || site.city) {
        <div
          class="flex flex-col divide-y divide-border rounded-xl border border-border bg-card shadow-sm"
        >
          @if (site.phone) {
            <div class="flex items-center gap-3 p-4">
              <app-icon name="lucidePhone" size="20" class="text-primary" />
              <div class="flex flex-col">
                <span class="text-xs text-muted-foreground">تلفن</span>
                <a
                  [href]="'tel:' + phoneHref(site.phone)"
                  dir="ltr"
                  class="self-start font-medium hover:underline"
                  >{{ site.phone }}</a
                >
              </div>
            </div>
          }
          @if (site.address || site.city) {
            <div class="flex items-center gap-3 p-4">
              <app-icon name="lucideMapPin" size="20" class="text-primary" />
              <div class="flex flex-col">
                <span class="text-xs text-muted-foreground">نشانی</span>
                <span class="font-medium">{{
                  place(site.city, site.address)
                }}</span>
              </div>
            </div>
          }
        </div>
      } @else {
        <p class="text-muted-foreground">اطلاعات تماس هنوز ثبت نشده است.</p>
      }
    </section>
  `,
})
export class ContactPage implements OnInit {
  protected readonly store = inject(SiteStore);
  protected place = (city: string | null, address: string | null) =>
    [city, address].filter((x): x is string => !!x).join('، ');
  protected phoneHref = (p: string) => p.replace(/[^\d+]/g, '');
  ngOnInit(): void {
    this.store.setTitle('تماس');
  }
}
