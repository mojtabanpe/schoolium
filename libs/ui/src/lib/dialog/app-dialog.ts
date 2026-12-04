import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  viewChild,
} from '@angular/core';
import { HlmDialog, HlmDialogImports } from '@spartan-ng/helm/dialog';

/**
 * Product dialog. Composes the Spartan Helm dialog (overlay, portal, header, body, footer)
 * behind a small API. Provide a trigger via `[appDialogTrigger]`, or open/close it
 * imperatively (e.g. to prefill an edit form) via the `open()` / `close()` methods.
 */
@Component({
  selector: 'app-dialog',
  standalone: true,
  imports: [HlmDialogImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-dialog (closed)="closed.emit()">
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
  readonly closed = output<void>();

  private readonly _dialog = viewChild.required(HlmDialog);

  open(): void {
    this._dialog().open();
  }

  close(): void {
    this._dialog().close();
  }
}
