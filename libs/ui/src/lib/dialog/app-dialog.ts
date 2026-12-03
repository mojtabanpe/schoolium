import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';

/**
 * Product dialog. Composes the Spartan Helm dialog (overlay, portal, header, body, footer)
 * behind a small API. Provide a trigger via `[appDialogTrigger]` and optional actions via
 * `[appDialogFooter]`.
 */
@Component({
  selector: 'app-dialog',
  standalone: true,
  imports: [HlmDialogImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-dialog>
      <ng-content select="[appDialogTrigger]" />
      <hlm-dialog-content *hlmDialogPortal="let state">
        <div hlmDialogHeader>
          <h3 hlmDialogTitle>{{ title() }}</h3>
          @if (description()) {
            <p hlmDialogDescription>{{ description() }}</p>
          }
        </div>
        <ng-content />
        <div hlmDialogFooter class="empty:hidden">
          <ng-content select="[appDialogFooter]" />
        </div>
      </hlm-dialog-content>
    </hlm-dialog>
  `,
})
export class AppDialog {
  readonly title = input<string>('');
  readonly description = input<string>();
}
