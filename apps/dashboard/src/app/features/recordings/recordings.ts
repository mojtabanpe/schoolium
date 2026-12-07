import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GamDateInput, toLocalDateTimeInput } from '@schoolium/date-input';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Class, MeetingRecording } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { formatCount, persianize } from '@schoolium/numerals';

@Component({
  selector: 'gam-recordings',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, GamDateInput],
  templateUrl: './recordings.html',
})
export class Recordings implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly loading = signal(true);
  protected readonly items = signal<MeetingRecording[]>([]);
  protected readonly classes = signal<Class[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal<string | null>(null);
  protected readonly deleting = signal<MeetingRecording | null>(null);

  /** Per-row edits, keyed by recording id — the table edits in place. */
  protected edits: Record<string, { expiresAt: string; allowDownload: boolean }> = {};

  async ngOnInit() {
    await Promise.all([this.load(), this.loadClasses()]);
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('meeting_recordings')
      .select('*')
      .order('recorded_at', { ascending: false });
    const rows = (data ?? []) as MeetingRecording[];
    this.items.set(rows);
    this.edits = Object.fromEntries(
      rows.map((row) => [
        row.id,
        {
          expiresAt: toLocalDateTimeInput(row.expires_at),
          allowDownload: row.allow_download ?? false,
        },
      ]),
    );
    this.loading.set(false);
  }

  private async loadClasses() {
    const { data } = await this.database.client.from('classes').select('*');
    this.classes.set((data ?? []) as Class[]);
  }

  protected className(id: string | null): string {
    if (!id) return 'وبینار';
    return this.classes().find((item) => item.id === id)?.name ?? '—';
  }

  protected async save(row: MeetingRecording) {
    const edit = this.edits[row.id];
    if (!edit) return;
    this.saving.set(row.id);
    this.error.set(null);
    const { error } = await this.database.client
      .from('meeting_recordings')
      .update({
        expires_at: edit.expiresAt
          ? new Date(edit.expiresAt).toISOString()
          : null,
        allow_download: edit.allowDownload,
      })
      .eq('id', row.id);
    this.saving.set(null);
    if (error) return this.error.set(error.message);
    await this.load();
  }

  /** Removes the file at RoomKit too — see `deleteRecording` in the API. */
  protected async doDelete() {
    const row = this.deleting();
    if (!row) return;
    this.saving.set(row.id);
    const { error } = await this.database.client.request(
      `/meetings/recordings/${row.id}/delete`,
      {},
    );
    this.saving.set(null);
    this.deleting.set(null);
    if (error) return this.error.set(error.message);
    await this.load();
  }

  protected duration(seconds: number | null): string {
    if (!seconds) return '—';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.round((seconds % 3600) / 60);
    return hours
      ? persianize(`${hours}:${String(minutes).padStart(2, '0')}`)
      : `${formatCount(minutes)} دقیقه`;
  }

  protected size(bytes: number | null): string {
    if (!bytes) return '—';
    return `${(bytes / 1024 ** 3).toFixed(1)} گیگابایت`;
  }

  protected recordedOn(iso: string): string {
    return new Date(iso).toLocaleDateString('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }

  protected expired(row: MeetingRecording): boolean {
    return !!row.expires_at && new Date(row.expires_at).getTime() < Date.now();
  }
}
