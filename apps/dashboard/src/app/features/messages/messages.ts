import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { Message } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';

interface MessageRow extends Message {
  sender_name?: string;
  receiver_name?: string | null;
}

interface Recipient {
  id: string;
  fullName: string;
  role: string;
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'مدیر', ADMIN: 'مدیر', STAFF: 'کادر مدرسه', TEACHER: 'معلم', STUDENT: 'دانش‌آموز', PARENT: 'ولی',
};

@Component({
  selector: 'gam-messages',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows],
  templateUrl: './messages.html',
})
export class Messages implements OnInit {
  private readonly database = inject(DatabaseService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly convoLoading = signal(false);
  protected readonly threads = signal<MessageRow[]>([]);
  protected readonly conversation = signal<MessageRow[]>([]);
  protected readonly selectedThread = signal<string | null>(null);
  protected readonly showCompose = signal(false);
  protected replyText = '';
  protected composeText = '';
  protected composeRecipientId = '';
  protected recipientSearch = '';
  protected readonly recipients = signal<Recipient[]>([]);
  protected readonly composeError = signal<string | null>(null);

  protected readonly myId = computed(() => this.auth._profile()?.id ?? '');
  protected readonly family = computed(() => this.auth.isStudent() || this.auth.isParent());
  /** P13-1. Only the office deletes; the API checks the same thing. */
  protected readonly canDelete = computed(() => this.auth.isSuperAdmin() || this.auth.isAdmin());
  /** What the confirm sheet is about: one message, or the whole conversation. */
  protected readonly pendingDelete = signal<
    { kind: 'message'; id: string } | { kind: 'thread'; id: string } | null
  >(null);
  protected readonly deleting = signal(false);

  async ngOnInit() { await this.loadThreads(); }

  private async loadThreads() {
    this.loading.set(true);
    this.threads.set(await this.call<MessageRow[]>('/messages/threads').catch(() => []));
    this.loading.set(false);
  }

  protected async selectThread(threadId: string) {
    this.selectedThread.set(threadId);
    this.convoLoading.set(true);
    this.conversation.set(await this.call<MessageRow[]>(`/messages/threads/${threadId}`).catch(() => []));
    this.convoLoading.set(false);
  }

  protected async sendReply() {
    const thread = this.selectedThread();
    if (!thread || !this.replyText.trim()) return;
    await this.call('/messages', { threadId: thread, body: this.replyText.trim() });
    this.replyText = '';
    await this.selectThread(thread);
  }

  protected async openCompose() {
    this.composeText = '';
    this.composeRecipientId = '';
    this.recipientSearch = '';
    this.composeError.set(null);
    this.showCompose.set(true);
    if (!this.recipients().length) this.recipients.set(await this.call<Recipient[]>('/messages/recipients').catch(() => []));
  }

  protected askDeleteMessage(id: string) { this.pendingDelete.set({ kind: 'message', id }); }
  protected askDeleteThread(id: string) { this.pendingDelete.set({ kind: 'thread', id }); }

  /**
   * A deleted thread leaves nothing to show, so the pane is cleared; a deleted message
   * only reloads the conversation it was in.
   */
  protected async confirmDelete() {
    const target = this.pendingDelete();
    if (!target) return;
    this.deleting.set(true);
    try {
      await this.remove(target.kind === 'thread' ? `/messages/threads/${target.id}` : `/messages/${target.id}`);
      this.pendingDelete.set(null);
      if (target.kind === 'thread') {
        if (this.selectedThread() === target.id) {
          this.selectedThread.set(null);
          this.conversation.set([]);
        }
        await this.loadThreads();
      } else {
        const thread = this.selectedThread();
        await this.loadThreads();
        // The thread's last message may have gone with it.
        if (thread && this.threads().some((row) => row.thread_id === thread)) {
          await this.selectThread(thread);
        } else {
          this.selectedThread.set(null);
          this.conversation.set([]);
        }
      }
    } finally {
      this.deleting.set(false);
    }
  }


  protected roleLabel(role: string) { return ROLE_LABELS[role] ?? ''; }

  protected filteredRecipients() {
    const term = this.recipientSearch.trim();
    const rows = this.recipients();
    const hits = term ? rows.filter((row) => row.fullName.includes(term)) : rows;
    // keep the chosen person in the list even when the search hides them
    const chosen = rows.find((row) => row.id === this.composeRecipientId);
    return chosen && !hits.includes(chosen) ? [chosen, ...hits.slice(0, 199)] : hits.slice(0, 200);
  }

  /** Name of the other person in a thread, as the list shows it. */
  protected counterpart(t: MessageRow) {
    if (t.sender_id === this.myId()) return t.receiver_name ?? 'دفتر مدرسه';
    return t.sender_name ?? '—';
  }

  /** A family may write to the office (no recipient); staff address a person. */
  protected async sendNewMessage() {
    if (!this.composeText.trim()) return;
    if (!this.family() && !this.composeRecipientId) { this.composeError.set('گیرنده را انتخاب کنید.'); return; }
    try {
      const sent = await this.call<MessageRow>('/messages', { body: this.composeText.trim(), ...(this.composeRecipientId ? { recipientId: this.composeRecipientId } : {}) });
      this.showCompose.set(false);
      await this.loadThreads();
      if (sent?.thread_id) await this.selectThread(sent.thread_id);
    } catch (error) {
      this.composeError.set(error instanceof Error ? error.message : 'ارسال پیام انجام نشد.');
    }
  }

  /**
   * Through the scoped `/messages` API, not `/data/query`: the gateway cannot express
   * "a thread I am part of", so a family was refused its own conversations.
   */
  private async call<T>(path: string, body?: unknown): Promise<T> {
    const { data, error } = await this.database.client.request<T>(path, body);
    if (error) throw new Error(error.message);
    return data as T;
  }

  private async remove(path: string): Promise<void> {
    const { error } = await this.database.client.send({ path, method: 'DELETE' });
    if (error) throw new Error(error.message);
  }
}
