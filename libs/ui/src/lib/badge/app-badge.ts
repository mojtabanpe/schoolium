import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmBadge, type BadgeVariants } from '@spartan-ng/helm/badge';

/**
 * Product badge. Thin wrapper over the Spartan Helm badge with a default variant.
 */
@Component({
  selector: 'app-badge',
  standalone: true,
  imports: [HlmBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span hlmBadge [variant]="variant()"><ng-content /></span>`,
})
export class AppBadge {
  readonly variant = input<BadgeVariants['variant']>('default');
}
