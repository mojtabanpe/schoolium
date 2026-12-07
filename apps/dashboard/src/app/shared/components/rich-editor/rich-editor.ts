import {
  Component,
  ElementRef,
  OnDestroy,
  afterNextRender,
  input,
  model,
  output,
  viewChild,
} from '@angular/core';
// `parchment` is quill's own dependency, not a direct one, so a bare
// `import('parchment')` does not resolve under pnpm. Quill re-exports it.
import Quill, { Parchment } from 'quill';

const BlockEmbed = Quill.import('blots/block/embed') as typeof Parchment.BlockBlot;

/**
 * Quill's stock video blot renders an <iframe>, which only works for embed URLs.
 * Uploaded files need a real <video> element instead.
 */
class VideoFileBlot extends BlockEmbed {
  static override blotName = 'videoFile';
  static override tagName = 'video';

  static override create(url: string): HTMLElement {
    const node = super.create(url) as HTMLVideoElement;
    node.setAttribute('src', url);
    node.setAttribute('controls', 'true');
    node.setAttribute('preload', 'metadata');
    return node;
  }

  static value(node: HTMLElement): string {
    return node.getAttribute('src') ?? '';
  }
}

Quill.register(VideoFileBlot);

const TOOLBAR = [
  [{ header: [2, 3, 4, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ align: [] }],
  ['blockquote', 'link'],
  ['clean'],
];

@Component({
  selector: 'gam-rich-editor',
  templateUrl: './rich-editor.html',
  styleUrl: './rich-editor.scss',
})
export class RichEditor implements OnDestroy {
  /** two-way bound HTML content */
  readonly html = model<string>('');
  readonly uploading = input(false);

  /** asks the host to upload the file and hand back a public URL */
  readonly requestUpload = output<{
    file: File;
    kind: 'image' | 'video';
    insert: (url: string) => void;
  }>();

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly fileInput =
    viewChild.required<ElementRef<HTMLInputElement>>('fileInput');

  private quill: Quill | null = null;
  private pendingKind: 'image' | 'video' = 'image';
  /** guards against echoing our own change back into the editor */
  private applyingExternal = false;

  constructor() {
    afterNextRender(() => {
      const quill = new Quill(this.host().nativeElement, {
        theme: 'snow',
        modules: { toolbar: TOOLBAR },
        placeholder: 'متن، عکس و ویدئوی این بخش را وارد کنید…',
      });

      quill.root.setAttribute('dir', 'rtl');
      quill.clipboard.dangerouslyPasteHTML(this.html() ?? '');

      quill.on('text-change', () => {
        if (this.applyingExternal) return;
        this.html.set(quill.root.innerHTML);
      });

      this.quill = quill;
    });
  }

  /** replaces the editor contents — used when the host loads a different record */
  setHtml(value: string): void {
    const quill = this.quill;
    if (!quill) return;
    this.applyingExternal = true;
    quill.clipboard.dangerouslyPasteHTML(value ?? '');
    this.applyingExternal = false;
  }

  protected pickMedia(kind: 'image' | 'video'): void {
    this.pendingKind = kind;
    const input = this.fileInput().nativeElement;
    input.accept = kind === 'image' ? 'image/*' : 'video/*';
    input.value = '';
    input.click();
  }

  protected onFileChosen(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;

    const kind = this.pendingKind;
    this.requestUpload.emit({
      file,
      kind,
      insert: (url: string) => this.insertMedia(url, kind),
    });
  }

  private insertMedia(url: string, kind: 'image' | 'video'): void {
    const quill = this.quill;
    if (!quill) return;

    const index = quill.getSelection(true)?.index ?? quill.getLength();
    quill.insertEmbed(index, kind === 'image' ? 'image' : 'videoFile', url, 'user');
    quill.setSelection(index + 1, 0);
    this.html.set(quill.root.innerHTML);
  }

  ngOnDestroy(): void {
    this.quill = null;
  }
}
