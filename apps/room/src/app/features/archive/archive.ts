import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  ArchiveService,
  type ArchivedFile,
  type ArchivedRecording,
} from '../../core/archive.service';
import { SessionService } from '../../core/session.service';
import { formatCount } from '@schoolium/numerals';

@Component({
  selector: 'gam-room-archive',
  imports: [FormsModule],
  templateUrl: './archive.html',
  styleUrl: './archive.scss',
})
export class Archive {
  private readonly archive = inject(ArchiveService);
  private readonly router = inject(Router);

  protected readonly session = inject(SessionService);
  protected readonly items = signal<ArchivedRecording[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly playing = signal<ArchivedRecording | null>(null);
  protected readonly files = signal<ArchivedFile[]>([]);

  protected search = '';
  protected readonly query = signal('');

  protected readonly filtered = computed(() => {
    const needle = this.query().trim();
    if (!needle) return this.items();
    return this.items().filter((item) => item.title.includes(needle));
  });

  protected credentials = { identifier: '', password: '' };

  constructor() {
    if (this.session.user()) void this.load();
  }

  protected async signIn() {
    this.error.set(null);
    const message = await this.session.signIn(
      this.credentials.identifier.trim(),
      this.credentials.password,
    );
    if (message) return this.error.set(message);
    await this.load();
  }

  protected async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.items.set(await this.archive.list());
      // The lesson's material is a side dish: if it fails, the recordings the
      // student actually came for are still on the page.
      this.files.set(await this.archive.files().catch(() => []));
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'خطای نامشخص');
    } finally {
      this.loading.set(false);
    }
  }

  protected applySearch() {
    this.query.set(this.search);
  }

  protected async signOut() {
    await this.session.signOut();
    this.items.set([]);
    this.files.set([]);
    this.playing.set(null);
  }

  protected async openFile(file: ArchivedFile, download: boolean) {
    try {
      await this.archive.openFile(file, download);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'فایل باز نشد.');
    }
  }

  protected sizeLabel(bytes: number): string {
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} م‌ب`
      : `${Math.max(1, Math.round(bytes / 1024))} ک‌ب`;
  }

  protected backHome() {
    this.router.navigate(['/']);
  }

  /** "۱ ساعت و ۳۰ دقیقه" reads better on a class than "90:00". */
  protected duration(seconds: number | null): string {
    if (!seconds) return '—';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    if (!hours) return `${formatCount(minutes)} دقیقه`;
    if (!minutes) return `${formatCount(hours)} ساعت`;
    return `${formatCount(hours)} ساعت و ${formatCount(minutes)} دقیقه`;
  }

  protected recordedOn(iso: string): string {
    return new Date(iso).toLocaleDateString('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
}
