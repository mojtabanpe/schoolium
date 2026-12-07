import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FilesService, type RoomFile } from '../../../core/files.service';
import {
  WhiteboardService,
  type BoardDocument,
  type BoardTool,
  type Shape,
} from '../../../core/whiteboard.service';
import { PersianCountPipe } from '@schoolium/numerals-ui';

type PdfjsModule = typeof import('pdfjs-dist');
type PdfDocumentProxy = Awaited<ReturnType<PdfjsModule['getDocument']>['promise']>;

let pdfjsPromise: Promise<PdfjsModule> | null = null;
function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        'pdf.worker.min.mjs',
        document.baseURI,
      ).toString();
      return mod;
    });
  }
  return pdfjsPromise;
}

/** the board keeps one shape, so a diagram cannot be squashed by a narrow window */
const ASPECT = 9 / 16;

const COLORS = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#f59e0b', '#ffffff'];

/**
 * The board's canvas and its tools.
 *
 * Every change redraws the whole page rather than painting incrementally. A
 * board is a few hundred shapes at most, and the alternative — keeping a
 * painted bitmap in step with arriving, erased and still-unfinished strokes —
 * is where this kind of component usually goes wrong.
 */
@Component({
  selector: 'gam-room-whiteboard',
  imports: [FormsModule, PersianCountPipe],
  templateUrl: './whiteboard.html',
  styleUrl: './whiteboard.scss',
})
export class Whiteboard {
  readonly isHost = input(false);

  protected readonly board = inject(WhiteboardService);
  protected readonly fileStore = inject(FilesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  protected readonly colors = COLORS;
  protected readonly tools: { id: BoardTool; icon: string; label: string }[] = [
    { id: 'pen', icon: '✏️', label: 'قلم' },
    { id: 'line', icon: '📏', label: 'خط' },
    { id: 'arrow', icon: '➡️', label: 'فلش' },
    { id: 'rect', icon: '▭', label: 'مستطیل' },
    { id: 'ellipse', icon: '◯', label: 'دایره' },
    { id: 'text', icon: '🅰', label: 'متن' },
    { id: 'image', icon: '🖼️', label: 'تصویر' },
    { id: 'eraser', icon: '🧽', label: 'پاک‌کن' },
  ];
  protected readonly widths = [2, 4, 8, 16];
  /** where the text box is waiting, in board units */
  protected readonly textAt = signal<[number, number] | null>(null);
  protected readonly textDraft = signal('');
  /** the file the next click will place, once the teacher has picked one */
  protected readonly pendingImage = signal<string | null>(null);
  /** picker bar for presenting a PDF book or image full-screen on the board */
  protected readonly bookPickerOpen = signal(false);
  protected readonly docLoading = signal(false);
  protected readonly docError = signal<string | null>(null);
  protected readonly pageJump = signal('');

  private drawing: Shape | null = null;
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly pdfDocs = new Map<string, Promise<PdfDocumentProxy>>();
  private readonly pdfPages = new Map<string, HTMLCanvasElement>();
  private readonly pdfRendering = new Set<string>();
  private frame = 0;

  protected readonly imageFiles = () =>
    this.fileStore.files().filter((f) => f.mime.startsWith('image/'));

  protected readonly bookFiles = () =>
    this.fileStore.files().filter(
      (f) => f.mime === 'application/pdf' || f.mime.startsWith('image/'),
    );

  constructor() {
    effect(() => {
      // read everything the drawing depends on, then repaint
      this.board.page();
      this.board.drafts();
      const doc = this.board.doc();
      this.pageJump.set(doc ? String(doc.page) : '');
      if (doc) void this.ensureDocReady(doc);
      else {
        this.docLoading.set(false);
        this.docError.set(null);
      }
      this.paint();
    });

    const observer = new ResizeObserver(() => this.paint());
    effect(() => observer.observe(this.canvasRef().nativeElement));
    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      for (const promise of this.pdfDocs.values()) {
        void promise.then((pdf) => pdf.cleanup()).catch(() => undefined);
      }
      this.pdfDocs.clear();
      this.pdfPages.clear();
    });
  }

  protected pick(tool: BoardTool) {
    this.board.tool.set(tool);
    this.textAt.set(null);
    if (tool !== 'image') this.pendingImage.set(null);
  }

  protected async pickBookFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.isHost()) return;
    const uploaded = await this.fileStore.upload(file, true);
    if (uploaded) {
      this.bookPickerOpen.set(false);
      await this.board.presentDocument(uploaded);
    }
  }

  protected async presentExisting(file: RoomFile) {
    if (!this.isHost()) return;
    this.bookPickerOpen.set(false);
    await this.board.presentDocument(file);
  }

  protected async jumpToPage() {
    const doc = this.board.doc();
    if (!doc || !this.isHost()) return;
    const parsed = parsePageNumber(this.pageJump());
    if (parsed !== null) await this.board.goToDocPage(parsed);
    else this.pageJump.set(String(doc.page));
  }

  // ------------------------------------------------------------------- input

  protected down(event: PointerEvent) {
    if (!this.board.canDraw()) return;
    const at = this.pointOf(event);
    const tool = this.board.tool();

    if (tool === 'eraser') {
      const hit = this.shapeAt(at);
      if (hit) void this.board.erase(hit);
      return;
    }
    if (tool === 'text') {
      this.textAt.set(at);
      this.textDraft.set('');
      return;
    }
    if (tool === 'image') {
      const id = this.pendingImage();
      if (id) void this.placeImage(id, at);
      return;
    }

    this.drawing = this.board.newShape(tool, at);
    if (this.drawing) {
      this.canvasRef().nativeElement.setPointerCapture(event.pointerId);
      // a click with no drag still has to become something visible
      this.drawing.points.push(at[0], at[1]);
    }
  }

  protected move(event: PointerEvent) {
    if (!this.drawing) return;
    this.board.extend(this.drawing, this.pointOf(event));
    this.paint();
  }

  protected up() {
    const shape = this.drawing;
    this.drawing = null;
    if (shape) void this.board.commit(shape);
  }

  protected async submitText() {
    const at = this.textAt();
    const text = this.textDraft();
    this.textAt.set(null);
    this.textDraft.set('');
    if (at) await this.board.addText(at, text);
  }

  private async placeImage(id: string, at: [number, number]) {
    const image = await this.loadImage(id).catch(() => null);
    if (!image) return;
    // keep the picture's own proportions inside the board's
    await this.board.addImage(at, id, image.naturalHeight / image.naturalWidth / ASPECT);
    this.pendingImage.set(null);
  }

  /** board units from a pointer event, clamped so a drag off the edge stays sane */
  private pointOf(event: PointerEvent): [number, number] {
    const rect = this.canvasRef().nativeElement.getBoundingClientRect();
    return [
      clamp((event.clientX - rect.left) / rect.width),
      clamp((event.clientY - rect.top) / rect.height),
    ];
  }

  // ------------------------------------------------------------------ picking

  private shapeAt(at: [number, number]): Shape | null {
    // topmost first: the last thing drawn is the thing being pointed at
    const shapes = this.board.page().shapes;
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (this.hits(shapes[i], at)) return shapes[i];
    }
    return null;
  }

  private hits(shape: Shape, [x, y]: [number, number]): boolean {
    const near = Math.max(0.012, shape.width / 600);
    if (shape.kind === 'pen') {
      for (let i = 0; i + 3 < shape.points.length; i += 2) {
        const d = distanceToSegment(
          x, y,
          shape.points[i], shape.points[i + 1],
          shape.points[i + 2], shape.points[i + 3],
        );
        if (d <= near) return true;
      }
      return false;
    }

    const [x1, y1, x2, y2] = shape.points;
    const left = Math.min(x1, x2) - near;
    const right = Math.max(x1, x2) + near;
    const top = Math.min(y1, y2) - near;
    const bottom = Math.max(y1, y2) + near;
    // text is anchored at its point and runs to the right — give it a box
    if (shape.kind === 'text') {
      return x <= x1 + 0.02 && x >= x1 - 0.3 && Math.abs(y - y1) < 0.04;
    }
    return x >= left && x <= right && y >= top && y <= bottom;
  }

  // ----------------------------------------------------------------- painting

  /** batched into a frame: a fast pointer fires far more often than the screen refreshes */
  private paint() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.render());
  }

  private render() {
    const canvas = this.canvasRef().nativeElement;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;

    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const doc = this.board.doc();
    if (doc) {
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(0, 0, rect.width, rect.height);
      this.drawDocumentBackground(ctx, doc, rect.width, rect.height);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, rect.width, rect.height);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const all = [...this.board.page().shapes, ...this.board.drafts()];
    if (this.drawing) all.push(this.drawing);
    for (const shape of all) this.drawShape(ctx, shape, rect.width, rect.height);
  }

  private drawDocumentBackground(
    ctx: CanvasRenderingContext2D,
    doc: BoardDocument,
    w: number,
    h: number,
  ) {
    let source: CanvasImageSource | null = null;
    let srcW = 0;
    let srcH = 0;

    if (doc.mime === 'application/pdf') {
      const rendered = this.pdfPages.get(`${doc.fileId}:${doc.page}`);
      if (rendered) {
        source = rendered;
        srcW = rendered.width;
        srcH = rendered.height;
      }
    } else {
      const image = this.images.get(doc.fileId);
      if (image) {
        source = image;
        srcW = image.naturalWidth;
        srcH = image.naturalHeight;
      }
    }

    if (!source || !srcW || !srcH) return;

    const pad = 4;
    const availW = Math.max(1, w - pad * 2);
    const availH = Math.max(1, h - pad * 2);
    const scale = Math.min(availW / srcW, availH / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const dx = (w - drawW) / 2;
    const dy = (h - drawH) / 2;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(dx, dy, drawW, drawH);
    ctx.drawImage(source, dx, dy, drawW, drawH);
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 1;
    ctx.strokeRect(dx, dy, drawW, drawH);
  }

  private async ensureDocReady(doc: BoardDocument) {
    if (doc.mime === 'application/pdf') {
      const key = `${doc.fileId}:${doc.page}`;
      if (this.pdfPages.has(key)) {
        this.docLoading.set(false);
        this.docError.set(null);
        return;
      }
      if (this.pdfRendering.has(key)) return;
      this.pdfRendering.add(key);
      this.docLoading.set(true);
      this.docError.set(null);

      try {
        const pdf = await this.loadPdf(doc.fileId);
        if (this.isHost() && pdf.numPages !== doc.pageCount) {
          void this.board.setDocPageCount(doc.fileId, pdf.numPages);
        }
        const pageNum = Math.min(Math.max(1, doc.page), pdf.numPages);
        const page = await pdf.getPage(pageNum);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, Math.max(1.2, 1600 / Math.max(base.width, base.height)));
        const viewport = page.getViewport({ scale });

        const offscreen = document.createElement('canvas');
        offscreen.width = Math.round(viewport.width);
        offscreen.height = Math.round(viewport.height);
        const offCtx = offscreen.getContext('2d');
        if (!offCtx) throw new Error('no-canvas');

        await page.render({ canvas: offscreen, canvasContext: offCtx, viewport }).promise;

        if (this.pdfPages.size >= 12) {
          const oldest = this.pdfPages.keys().next().value;
          if (oldest) this.pdfPages.delete(oldest);
        }
        this.pdfPages.set(key, offscreen);
        this.paint();
      } catch {
        this.docError.set('بارگذاری صفحهٔ کتاب ممکن نشد.');
      } finally {
        this.pdfRendering.delete(key);
        const current = this.board.doc();
        if (current && `${current.fileId}:${current.page}` === key) {
          this.docLoading.set(false);
        }
      }
      return;
    }

    if (this.images.has(doc.fileId)) {
      this.docLoading.set(false);
      this.docError.set(null);
      return;
    }
    this.docLoading.set(true);
    this.docError.set(null);
    try {
      await this.loadImage(doc.fileId);
      this.paint();
    } catch {
      this.docError.set('بارگذاری تصویر ممکن نشد.');
    } finally {
      if (this.board.doc()?.fileId === doc.fileId) this.docLoading.set(false);
    }
  }

  private loadPdf(fileId: string): Promise<PdfDocumentProxy> {
    const cached = this.pdfDocs.get(fileId);
    if (cached) return cached;

    const promise = (async () => {
      const [pdfjs, url] = await Promise.all([loadPdfjs(), this.fileStore.objectUrl(fileId)]);
      return pdfjs.getDocument({ url }).promise;
    })();
    this.pdfDocs.set(fileId, promise);
    promise.catch(() => this.pdfDocs.delete(fileId));
    return promise;
  }

  private drawShape(ctx: CanvasRenderingContext2D, shape: Shape, w: number, h: number) {
    const px = (i: number) => shape.points[i] * w;
    const py = (i: number) => shape.points[i] * h;
    ctx.strokeStyle = shape.color;
    ctx.fillStyle = shape.color;
    ctx.lineWidth = shape.width;

    if (shape.kind === 'image') {
      const image = this.images.get(shape.imageId ?? '');
      if (image) ctx.drawImage(image, px(0), py(1), px(2) - px(0), py(3) - py(1));
      else if (shape.imageId) void this.loadImage(shape.imageId).then(() => this.paint());
      return;
    }

    if (shape.kind === 'text') {
      ctx.font = `${Math.round(shape.width * 6 + 10)}px Vazirmatn, sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(shape.text ?? '', px(0), py(1));
      return;
    }

    ctx.beginPath();
    if (shape.kind === 'pen') {
      ctx.moveTo(px(0), py(1));
      for (let i = 2; i + 1 < shape.points.length; i += 2) ctx.lineTo(px(i), py(i + 1));
    } else if (shape.kind === 'rect') {
      ctx.rect(px(0), py(1), px(2) - px(0), py(3) - py(1));
    } else if (shape.kind === 'ellipse') {
      ctx.ellipse(
        (px(0) + px(2)) / 2, (py(1) + py(3)) / 2,
        Math.abs(px(2) - px(0)) / 2, Math.abs(py(3) - py(1)) / 2,
        0, 0, Math.PI * 2,
      );
    } else {
      ctx.moveTo(px(0), py(1));
      ctx.lineTo(px(2), py(3));
      if (shape.kind === 'arrow') this.head(ctx, px(0), py(1), px(2), py(3), shape.width);
    }
    ctx.stroke();
  }

  private head(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const size = 8 + width * 2;
    for (const turn of [Math.PI * 0.85, -Math.PI * 0.85]) {
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 + size * Math.cos(angle + turn), y2 + size * Math.sin(angle + turn));
    }
  }

  private async loadImage(id: string): Promise<HTMLImageElement> {
    const cached = this.images.get(id);
    if (cached) return cached;

    const url = await this.fileStore.objectUrl(id);
    const image = new Image();
    image.src = url;
    await image.decode();
    this.images.set(id, image);
    return image;
  }
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, n));
}

function parsePageNumber(raw: string): number | null {
  const normalized = raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .trim();
  const n = Number(normalized);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function distanceToSegment(x: number, y: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
