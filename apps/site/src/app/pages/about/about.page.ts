import {
  ChangeDetectionStrategy,
  Component,
  inject,
  type OnInit,
} from '@angular/core';
import { SiteStore } from '../../core/site.store';

@Component({
  selector: 'app-about-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let site = store.site()!;
    <section class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 class="text-2xl font-bold">معرفی {{ site.name }}</h1>
      @if (site.city) {
        <p class="text-sm text-muted-foreground">{{ site.city }}</p>
      }
      @if (site.about) {
        <p class="whitespace-pre-line leading-8">{{ site.about }}</p>
      } @else {
        <p class="text-muted-foreground">اطلاعات معرفی هنوز ثبت نشده است.</p>
      }
    </section>
  `,
})
export class AboutPage implements OnInit {
  protected readonly store = inject(SiteStore);
  ngOnInit(): void {
    this.store.setTitle('معرفی');
  }
}
