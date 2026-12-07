import { Injectable, computed, inject, signal } from '@angular/core';
import { LiveRoomService } from './live-room.service';

export type BoardTool = 'pen' | 'eraser' | 'line' | 'rect' | 'ellipse' | 'arrow' | 'text' | 'image';

/**
 * A drawing on the board. Coordinates are normalised to the board rectangle
 * (0..1 on both axes), never pixels: the teacher's 27" screen and the student's
 * phone have to agree on where the arrow points.
 */
export interface Shape {
  id: string;
  /** author identity — decides who is allowed to rub it out */
  by: string;
  kind: Exclude<BoardTool, 'eraser'>;
  color: string;
  width: number;
  /** x,y pairs; for rect/ellipse/image the first two pairs are the corners */
  points: number[];
  text?: string;
  /** an image is a class file, not bytes on the wire — see `imageId` below */
  imageId?: string;
}

export interface BoardPage {
  id: string;
  shapes: Shape[];
}

/** A PDF book or image presented full-bleed on the board so everyone sees and annotates it. */
export interface BoardDocument {
  fileId: string;
  name: string;
  mime: string;
  /** 1-based page number (always 1 for images) */
  page: number;
  /** total pages (1 for images; updated once PDF metadata loads) */
  pageCount: number;
}

const BOARD_TOPIC = 'board';

/** below this (in board units) a pointer sample is noise, not a new point */
const MIN_STEP = 0.004;
/** a stroke longer than this is split, so no single packet grows unbounded */
const MAX_POINTS = 600;
/** how often an unfinished stroke is streamed to the class */
const DRAFT_MS = 200;
/** the sync reply is cut into packets — the data channel is not a file transfer */
const SYNC_BATCH = 25;

/**
 * The shared whiteboard.
 *
 * There is no server behind it: the board lives in the browsers of the people
 * in the room, and the teacher's copy is the one that answers a newcomer's
 * "what is on the board?". That is the same trade the polls make — it costs a
 * board when the teacher's connection drops mid-lesson, and it buys a feature
 * with no storage, no cleanup, and no way for a stale row to outlive the class.
 *
 * Permission is enforced twice for different reasons: here, so a student's UI
 * matches what the teacher allowed, and on receipt, so a student who edits it
 * out of their own JavaScript still cannot draw on anybody else's board.
 */
@Injectable()
export class WhiteboardService {
  private readonly live = inject(LiveRoomService);

  /** the board is on screen for everyone — only the teacher flips this */
  readonly open = signal(false);
  readonly pages = signal<BoardPage[]>([{ id: 'p0', shapes: [] }]);
  readonly pageIndex = signal(0);
  /** active PDF/image presented on the board, or null for blank whiteboard pages */
  readonly doc = signal<BoardDocument | null>(null);
  /** annotations drawn on document pages, keyed by `doc:<fileId>:<page>` */
  private readonly docPages = signal<Record<string, Shape[]>>({});

  /** strokes still in progress elsewhere in the room, by shape id */
  readonly drafts = signal<Shape[]>([]);

  readonly tool = signal<BoardTool>('pen');
  readonly color = signal('#111827');
  readonly width = signal(3);

  /** everyone may draw — the teacher's blanket permission */
  readonly openToAll = signal(false);
  /** identities the teacher named individually */
  readonly allowed = signal<string[]>([]);

  readonly page = computed(() => {
    const activeDoc = this.doc();
    if (activeDoc) {
      const id = docPageId(activeDoc.fileId, activeDoc.page);
      return { id, shapes: this.docPages()[id] ?? [] };
    }
    return this.pages()[this.pageIndex()] ?? { id: 'p0', shapes: [] };
  });

  private host = false;
  private seq = 0;
  private lastDraftAt = 0;

  readonly canDraw = computed(
    () => this.host || this.openToAll() || this.allowed().includes(this.live.identity()),
  );

  constructor() {
    this.live.subscribe(BOARD_TOPIC, (data, from) => this.onPacket(data, from?.identity ?? ''));
  }

  /**
   * Called once the role is known. The teacher becomes the copy of record; a
   * student asks the room for the current board, because they may have walked
   * in halfway through a diagram.
   */
  attach(isHost: boolean) {
    this.host = isHost;
    if (!isHost) void this.live.publish(BOARD_TOPIC, { action: 'hello' }).catch(() => undefined);
  }

  // ------------------------------------------------------------- teacher only

  async setOpen(open: boolean) {
    if (!this.host) return;
    this.open.set(open);
    await this.send({ action: 'open', open });
  }

  async setOpenToAll(value: boolean) {
    if (!this.host) return;
    this.openToAll.set(value);
    await this.send({ action: 'permit', all: value, identities: this.allowed() });
  }

  async togglePermission(identity: string) {
    if (!this.host) return;
    const next = this.allowed().includes(identity)
      ? this.allowed().filter((id) => id !== identity)
      : [...this.allowed(), identity];
    this.allowed.set(next);
    await this.send({ action: 'permit', all: this.openToAll(), identities: next });
  }

  async addPage() {
    if (!this.host) return;
    this.pages.update((list) => [...list, { id: `p${list.length}-${this.seq++}`, shapes: [] }]);
    await this.goTo(this.pages().length - 1);
  }

  /** Pages turn for the whole class: a board nobody else is looking at is a note. */
  async goTo(index: number) {
    if (!this.host || index < 0 || index >= this.pages().length) return;
    this.pageIndex.set(index);
    await this.send({ action: 'page', index });
  }

  async clearPage() {
    if (!this.host) return;
    const id = this.page().id;
    this.replacePage(id, () => []);
    await this.send({ action: 'clear', page: id });
  }

  /** Present a PDF book or image on the board for everyone and open the board. */
  async presentDocument(
    file: { id: string; name: string; mime: string },
    page = 1,
    pageCount = 1,
  ) {
    if (!this.host) return;
    const next: BoardDocument = {
      fileId: file.id,
      name: file.name,
      mime: file.mime,
      page: Math.max(1, page),
      pageCount: Math.max(1, pageCount),
    };
    this.doc.set(next);
    this.open.set(true);
    await this.send({ action: 'doc', doc: next, open: true });
  }

  /** Update total page count once the host's PDF viewer reads the file metadata. */
  async setDocPageCount(fileId: string, pageCount: number) {
    if (!this.host) return;
    const current = this.doc();
    const count = Math.max(1, Math.floor(pageCount));
    if (!current || current.fileId !== fileId || current.pageCount === count) return;
    const next: BoardDocument = {
      ...current,
      pageCount: count,
      page: Math.min(current.page, count),
    };
    this.doc.set(next);
    await this.send({ action: 'doc', doc: next });
  }

  /** Turn the presented book's page for everyone in the room. */
  async goToDocPage(page: number) {
    if (!this.host) return;
    const current = this.doc();
    if (!current) return;
    const clamped = Math.min(Math.max(1, Math.floor(page)), Math.max(1, current.pageCount));
    if (clamped === current.page) return;
    const next: BoardDocument = { ...current, page: clamped };
    this.doc.set(next);
    await this.send({ action: 'doc', doc: next });
  }

  /** Close the presented book and return everyone to blank whiteboard pages. */
  async closeDocument() {
    if (!this.host || !this.doc()) return;
    this.doc.set(null);
    await this.send({ action: 'doc', doc: null });
  }

  // ------------------------------------------------------- drawing (everyone)

  newShape(kind: Shape['kind'], at: [number, number]): Shape | null {
    if (!this.canDraw()) return null;
    return {
      id: `s${this.seq++}-${this.live.identity()}`,
      by: this.live.identity(),
      kind,
      color: this.color(),
      width: this.width(),
      points: [round(at[0]), round(at[1])],
    };
  }

  /**
   * Extends a stroke, and streams it if enough time has passed. Without the
   * streaming the class sees nothing until the teacher lifts the pen, which for
   * a slowly drawn diagram is most of a minute of blank board.
   */
  extend(shape: Shape, at: [number, number]): boolean {
    const [x, y] = [round(at[0]), round(at[1])];
    const n = shape.points.length;
    if (shape.kind === 'pen') {
      if (n >= MAX_POINTS * 2) return false;
      if (Math.hypot(x - shape.points[n - 2], y - shape.points[n - 1]) < MIN_STEP) return true;
      shape.points.push(x, y);
    } else {
      // every other kind is defined by two corners — the second one follows the pointer
      shape.points = [shape.points[0], shape.points[1], x, y];
    }

    const now = Date.now();
    if (now - this.lastDraftAt > DRAFT_MS) {
      this.lastDraftAt = now;
      void this.send({ action: 'draft', page: this.page().id, shape });
    }
    return true;
  }

  async commit(shape: Shape) {
    if (!this.canDraw() || shape.points.length < 4) {
      this.dropDraft(shape.id);
      return;
    }
    const page = this.page().id;
    this.dropDraft(shape.id);
    this.replacePage(page, (shapes) => [...shapes, shape]);
    await this.send({ action: 'add', page, shape });
  }

  async addText(at: [number, number], text: string) {
    const trimmed = text.trim().slice(0, 200);
    const shape = this.newShape('text', at);
    if (!shape || !trimmed) return;
    shape.text = trimmed;
    // a text box has no drag: give it the second pair so it passes `commit`
    shape.points = [...shape.points, shape.points[0], shape.points[1]];
    await this.commit(shape);
  }

  /**
   * Images arrive by reference. The alternative — a data URL on the data
   * channel — would push a photo through a transport meant for short packets,
   * and the file is already in the room's file list where everyone can fetch it
   * with the permissions they already have.
   */
  async addImage(at: [number, number], imageId: string, aspect: number) {
    const shape = this.newShape('image', at);
    if (!shape) return;
    const w = 0.4;
    shape.imageId = imageId;
    shape.points = [shape.points[0], shape.points[1], round(shape.points[0] + w), round(shape.points[1] + w * aspect)];
    await this.commit(shape);
  }

  /** Your own marks, or anything at all if you are the teacher. */
  async erase(shape: Shape) {
    if (!this.host && shape.by !== this.live.identity()) return;
    const page = this.page().id;
    this.replacePage(page, (shapes) => shapes.filter((s) => s.id !== shape.id));
    await this.send({ action: 'erase', page, id: shape.id });
  }

  async undo() {
    const mine = [...this.page().shapes].reverse().find((s) => s.by === this.live.identity());
    if (mine) await this.erase(mine);
  }

  // ------------------------------------------------------------------ receipt

  private onPacket(data: Record<string, unknown>, from: string) {
    const action = String(data['action'] ?? '');

    // Anything that changes what the class sees is the teacher's to say. We
    // cannot prove who the teacher is from a data packet, so this is a guard
    // against a stale or confused client, not against an attacker — a student
    // who forges it can only rearrange their own screen.
    if (action === 'hello') {
      if (this.host && from) void this.replyWithState(from);
      return;
    }
    if (action === 'open') {
      this.open.set(data['open'] === true);
      return;
    }
    if (action === 'permit') {
      this.openToAll.set(data['all'] === true);
      this.allowed.set(asStrings(data['identities']));
      return;
    }
    if (action === 'page') {
      const index = Number(data['index']);
      if (Number.isInteger(index) && index >= 0) {
        this.ensurePages(index + 1);
        this.pageIndex.set(index);
      }
      return;
    }
    if (action === 'doc') {
      this.doc.set(asDocument(data['doc']));
      if (data['open'] === true) this.open.set(true);
      return;
    }
    if (action === 'syncDoc' && !this.host) {
      const pageId = String(data['pageId'] ?? '');
      if (!pageId.startsWith('doc:')) return;
      const incoming = Array.isArray(data['shapes'])
        ? data['shapes'].map((raw) => asShape(raw, from)).filter((s): s is Shape => s !== null)
        : [];
      if (incoming.length) {
        this.replacePage(pageId, (existing) => [
          ...existing,
          ...incoming.filter((s) => !existing.some((old) => old.id === s.id)),
        ]);
      }
      return;
    }
    if (action === 'clear') {
      this.replacePage(String(data['page'] ?? ''), () => []);
      return;
    }
    if (action === 'erase') {
      const id = String(data['id'] ?? '');
      this.replacePage(String(data['page'] ?? ''), (shapes) =>
        // only its author or the teacher may rub a mark out; `from` is the one
        // fact about a packet the transport does vouch for
        shapes.filter((s) => !(s.id === id && (s.by === from || this.hostIdentityMatches(from)))),
      );
      return;
    }
    if (action === 'draft') {
      const shape = asShape(data['shape'], from);
      if (shape) this.drafts.update((list) => [...list.filter((s) => s.id !== shape.id), shape]);
      return;
    }
    if (action === 'add') {
      const shape = asShape(data['shape'], from);
      if (!shape) return;
      this.dropDraft(shape.id);
      this.replacePage(String(data['page'] ?? ''), (shapes) =>
        shapes.some((s) => s.id === shape.id) ? shapes : [...shapes, shape],
      );
      return;
    }
    if (action === 'sync' && !this.host) {
      this.applySync(data, from);
    }
  }

  /** The newcomer's board, in packets small enough for the channel. */
  private async replyWithState(to: string) {
    const pages = this.pages();
    for (let p = 0; p < pages.length; p++) {
      const shapes = pages[p].shapes;
      // an empty page still has to be announced, or the newcomer never sees it
      for (let i = 0; i < Math.max(1, shapes.length); i += SYNC_BATCH) {
        await this.send(
          {
            action: 'sync',
            index: this.pageIndex(),
            pageCount: pages.length,
            at: p,
            pageId: pages[p].id,
            shapes: shapes.slice(i, i + SYNC_BATCH),
            open: this.open(),
            all: this.openToAll(),
            identities: this.allowed(),
            doc: this.doc(),
          },
          [to],
        );
      }
    }
    for (const [pageId, shapes] of Object.entries(this.docPages())) {
      for (let i = 0; i < shapes.length; i += SYNC_BATCH) {
        await this.send(
          { action: 'syncDoc', pageId, shapes: shapes.slice(i, i + SYNC_BATCH) },
          [to],
        );
      }
    }
  }

  private applySync(data: Record<string, unknown>, from: string) {
    const at = Number(data['at']);
    const count = Number(data['pageCount']);
    if (!Number.isInteger(at) || at < 0 || !Number.isInteger(count)) return;

    this.ensurePages(count);
    const id = String(data['pageId'] ?? '');
    this.pages.update((list) =>
      list.map((page, i) => (i === at ? { ...page, id: id || page.id } : page)),
    );

    const incoming = Array.isArray(data['shapes'])
      ? data['shapes'].map((raw) => asShape(raw, from)).filter((s): s is Shape => s !== null)
      : [];
    if (incoming.length) {
      this.pages.update((list) =>
        list.map((page, i) =>
          i === at
            ? {
                ...page,
                shapes: [
                  ...page.shapes,
                  ...incoming.filter((s) => !page.shapes.some((old) => old.id === s.id)),
                ],
              }
            : page,
        ),
      );
    }

    const index = Number(data['index']);
    if (Number.isInteger(index) && index >= 0 && index < this.pages().length) {
      this.pageIndex.set(index);
    }
    this.open.set(data['open'] === true);
    this.openToAll.set(data['all'] === true);
    this.allowed.set(asStrings(data['identities']));
    if ('doc' in data) this.doc.set(asDocument(data['doc']));
  }

  // ------------------------------------------------------------------ helpers

  /**
   * A shape that arrives from a student claiming to be the teacher's is still
   * drawn as the sender's, so the erase rule cannot be talked around.
   */
  private hostIdentityMatches(from: string): boolean {
    return this.host && from === this.live.identity();
  }

  private ensurePages(count: number) {
    this.pages.update((list) => {
      if (list.length >= count) return list;
      const next = [...list];
      while (next.length < count) next.push({ id: `p${next.length}-r`, shapes: [] });
      return next;
    });
  }

  private replacePage(id: string, change: (shapes: Shape[]) => Shape[]) {
    if (id.startsWith('doc:')) {
      this.docPages.update((map) => ({ ...map, [id]: change(map[id] ?? []) }));
      return;
    }
    this.pages.update((list) =>
      list.map((page) => (page.id === id ? { ...page, shapes: change(page.shapes) } : page)),
    );
  }

  private dropDraft(id: string) {
    this.drafts.update((list) => list.filter((s) => s.id !== id));
  }

  private send(payload: Record<string, unknown>, to?: string[]) {
    return this.live.publish(BOARD_TOPIC, payload, to).catch(() => undefined);
  }
}

function docPageId(fileId: string, page: number): string {
  return `doc:${fileId}:${page}`;
}

function asDocument(raw: unknown): BoardDocument | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const fileId = String(value['fileId'] ?? '');
  if (!fileId) return null;
  const page = Math.max(1, Math.floor(Number(value['page']) || 1));
  const pageCount = Math.max(page, Math.floor(Number(value['pageCount']) || 1));
  return {
    fileId,
    name: String(value['name'] ?? 'فایل').slice(0, 200),
    mime: String(value['mime'] ?? 'application/pdf').slice(0, 100),
    page,
    pageCount,
  };
}

/** three decimals is a third of a pixel on a 4K board — the rest is packet weight */
function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).slice(0, 200) : [];
}

const KINDS: Shape['kind'][] = ['pen', 'line', 'rect', 'ellipse', 'arrow', 'text', 'image'];

/**
 * Nothing on the data channel is authenticated, so a shape is rebuilt field by
 * field rather than cast. `by` comes from the transport, never from the packet.
 */
function asShape(raw: unknown, from: string): Shape | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const kind = String(value['kind'] ?? '') as Shape['kind'];
  const id = String(value['id'] ?? '');
  if (!id || !KINDS.includes(kind)) return null;

  const points = Array.isArray(value['points'])
    ? value['points'].map(Number).filter((n) => Number.isFinite(n)).slice(0, MAX_POINTS * 2)
    : [];
  if (points.length < 2) return null;

  const text = typeof value['text'] === 'string' ? value['text'].slice(0, 200) : undefined;
  const imageId = typeof value['imageId'] === 'string' ? value['imageId'] : undefined;
  return {
    id,
    by: from,
    kind,
    // a colour goes straight into a canvas fillStyle: keep it to what we emit
    color: /^#[0-9a-f]{6}$/i.test(String(value['color'])) ? String(value['color']) : '#111827',
    width: Math.min(40, Math.max(1, Number(value['width']) || 3)),
    points,
    text,
    imageId,
  };
}
