import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmLabel } from '@spartan-ng/helm/label';

/**
 * Product text input with an optional label. Emits `valueChange` so it can be used with
 * two-way binding `[(value)]`, while keeping the underlying Helm input as the single source
 * of styling.
 */
@Component({
  selector: 'app-input',
  standalone: true,
  imports: [HlmInput, HlmLabel],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col gap-1.5">
      @if (label()) {
        <label hlmLabel [for]="id()">{{ label() }}</label>
      }
      <input
        hlmInput
        [id]="id()"
        [type]="type()"
        [placeholder]="placeholder()"
        [value]="value()"
        (input)="valueChange.emit($any($event.target).value)"
      />
    </div>
  `,
})
export class AppInput {
  readonly id = input<string>('input');
  readonly label = input<string>();
  readonly type = input<string>('text');
  readonly placeholder = input<string>('');
  readonly value = input<string>('');
  readonly valueChange = output<string>();
}
