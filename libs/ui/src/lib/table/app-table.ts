import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import {
  HlmTable,
  HlmTableContainer,
  HlmTBody,
  HlmTd,
  HlmTh,
  HlmTHead,
  HlmTr,
} from '@spartan-ng/helm/table';

export interface TableColumn<T> {
  readonly key: keyof T & string;
  readonly header: string;
}

/**
 * Product data table. Renders a list of rows against a column definition using the Spartan
 * Helm table parts. Keep cell content presentational (format numbers/dates before passing in).
 * Emits `rowClick` so a host can open an editor for the clicked row.
 */
@Component({
  selector: 'app-table',
  standalone: true,
  imports: [
    HlmTableContainer,
    HlmTable,
    HlmTHead,
    HlmTBody,
    HlmTr,
    HlmTh,
    HlmTd,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div hlmTableContainer>
      <table hlmTable>
        <thead hlmTHead>
          <tr hlmTr>
            @for (col of columns(); track col.key) {
              <th
                hlmTh
                scope="col"
                class="bg-muted/60 text-xs font-medium text-muted-foreground"
              >
                {{ col.header }}
              </th>
            }
          </tr>
        </thead>
        <tbody hlmTBody>
          @for (row of rows(); track $index) {
            <tr
              hlmTr
              class="border-b border-border/60 transition-colors duration-150 hover:bg-accent/40"
              [class.cursor-pointer]="clickable()"
              (click)="rowClick.emit(row)"
            >
              @for (col of columns(); track col.key) {
                <td hlmTd>{{ row[col.key] }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class AppTable<T extends object> {
  readonly columns = input<TableColumn<T>[]>([]);
  readonly rows = input<T[]>([]);
  readonly rowClick = output<T>();
  /**
   * Whether clicking a row does something in the host (e.g. opens an editor).
   * Hosts without a row action — or with a disabled one, like read-only demo
   * mode — pass false so rows don't advertise a pointer cursor.
   */
  readonly clickable = input(true);
}
