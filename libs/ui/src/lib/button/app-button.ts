import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmButton, type ButtonVariants } from '@spartan-ng/helm/button';

/**
 * Product button. Wraps the Spartan Helm button with sensible defaults and a deliberately
 * small API. Apps must use `app-button` rather than `hlmBtn` directly.
 */
@Component({
  selector: 'app-button',
  standalone: true,
  imports: [HlmButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      hlmBtn
      [variant]="variant()"
      [size]="size()"
      [type]="type()"
      [disabled]="disabled()"
    >
      <ng-content />
    </button>
  `,
})
export class AppButton {
  readonly variant = input<ButtonVariants['variant']>('default');
  readonly size = input<ButtonVariants['size']>('default');
  readonly type = input<'button' | 'submit' | 'reset'>('button');
  readonly disabled = input<boolean>(false);
}
