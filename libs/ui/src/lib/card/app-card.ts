import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  HlmCard,
  HlmCardContent,
  HlmCardDescription,
  HlmCardFooter,
  HlmCardHeader,
  HlmCardTitle,
} from '@spartan-ng/helm/card';

/**
 * Product card. Composes the Spartan Helm card parts and exposes a small declarative API.
 * Optional footer content is projected through `[appCardFooter]`.
 */
@Component({
  selector: 'app-card',
  standalone: true,
  imports: [
    HlmCard,
    HlmCardHeader,
    HlmCardTitle,
    HlmCardDescription,
    HlmCardContent,
    HlmCardFooter,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div hlmCard>
      @if (title() || description()) {
        <div hlmCardHeader>
          @if (title()) {
            <h3 hlmCardTitle>{{ title() }}</h3>
          }
          @if (description()) {
            <p hlmCardDescription>{{ description() }}</p>
          }
        </div>
      }
      <div hlmCardContent>
        <ng-content />
      </div>
      <div hlmCardFooter class="empty:hidden">
        <ng-content select="[appCardFooter]" />
      </div>
    </div>
  `,
})
export class AppCard {
  readonly title = input<string>();
  readonly description = input<string>();
}
