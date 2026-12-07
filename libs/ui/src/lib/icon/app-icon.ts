import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideBarChart3,
  lucideBell,
  lucideBuilding2,
  lucideCalendarDays,
  lucideCheck,
  lucideCheckCircle2,
  lucideChevronDown,
  lucideClipboardList,
  lucideClock,
  lucideFileText,
  lucideGauge,
  lucideGlobe,
  lucideGraduationCap,
  lucideLayers,
  lucideLayoutDashboard,
  lucideLock,
  lucideMapPin,
  lucideMenu,
  lucideNewspaper,
  lucideMonitorSmartphone,
  lucidePalette,
  lucidePhone,
  lucideRocket,
  lucideSchool,
  lucideShieldCheck,
  lucideSparkles,
  lucideStar,
  lucideUsers,
  lucideWand2,
  lucideX,
} from '@ng-icons/lucide';

/**
 * Product icon. Wraps the spartan-standard ng-icons engine so apps never import
 * `@ng-icons/*` directly. Register new icons here (single source of truth) and
 * consume them with `<app-icon name="lucideSchool" />`.
 */
@Component({
  selector: 'app-icon',
  standalone: true,
  imports: [NgIcon],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideBarChart3,
      lucideBell,
      lucideBuilding2,
      lucideCalendarDays,
      lucideCheck,
      lucideCheckCircle2,
      lucideChevronDown,
      lucideClipboardList,
      lucideClock,
      lucideFileText,
      lucideGauge,
      lucideGlobe,
      lucideGraduationCap,
      lucideLayers,
      lucideLayoutDashboard,
      lucideLock,
      lucideMapPin,
      lucideMenu,
      lucideNewspaper,
      lucideMonitorSmartphone,
      lucidePalette,
      lucidePhone,
      lucideRocket,
      lucideSchool,
      lucideShieldCheck,
      lucideSparkles,
      lucideStar,
      lucideUsers,
      lucideWand2,
      lucideX,
    }),
  ],
  template: `
    <ng-icon
      [name]="name()"
      [size]="size()"
      [strokeWidth]="strokeWidth()"
      [color]="color()"
    />
  `,
  host: {
    '[attr.aria-hidden]': 'ariaHidden()',
    class: 'app-icon',
  },
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        line-height: 0;
        vertical-align: middle;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppIcon {
  readonly name = input.required<string>();
  readonly size = input<string>('1em');
  readonly strokeWidth = input<string | number>('1.75');
  readonly color = input<string>();
  readonly ariaHidden = input<string>('true');
}
