import { Injectable, inject, signal } from '@angular/core';
import { LiveRoomService } from './live-room.service';

export interface Poll {
  id: string;
  question: string;
  options: string[];
  /** per option; only meaningful once the teacher has published a tally */
  counts: number[];
  open: boolean;
  /** what this browser voted, so the ballot can show its own choice back */
  myVote: number | null;
}

export interface Question {
  id: string;
  from: string;
  text: string;
  answered: boolean;
}

const POLL_TOPIC = 'poll';
const VOTE_TOPIC = 'vote';
const QA_TOPIC = 'qa';

const MAX_OPTIONS = 6;

/**
 * Quick polls and Q&A, both carried on the room's data channel.
 *
 * Counting happens in one place — the teacher's browser — and only the totals
 * are broadcast. The alternative, letting every client tally a broadcast ballot,
 * would show the class who voted for what, which is not what a quick poll is
 * for. It also means totals are only as reliable as the teacher's connection:
 * a vote that arrives while they are reconnecting is lost. For a show of hands
 * during a lesson that is the right trade; it is not an election.
 */
@Injectable()
export class InteractionService {
  private readonly live = inject(LiveRoomService);

  readonly poll = signal<Poll | null>(null);
  readonly questions = signal<Question[]>([]);

  /** votes for the poll this browser is hosting, by voter identity */
  private readonly ballots = new Map<string, number>();
  private hostIdentity = '';
  private seq = 0;

  constructor() {
    this.live.subscribe(POLL_TOPIC, (data, from) => this.onPoll(data, from?.identity ?? ''));
    this.live.subscribe(VOTE_TOPIC, (data, from) => this.onVote(data, from?.identity ?? ''));
    this.live.subscribe(QA_TOPIC, (data, from) => this.onQuestion(data, from));
  }

  // ------------------------------------------------------------------ polls

  async openPoll(question: string, options: string[]): Promise<void> {
    const text = question.trim();
    const choices = options.map((o) => o.trim()).filter(Boolean).slice(0, MAX_OPTIONS);
    if (!text || choices.length < 2) return;

    const id = `p${this.seq++}-${this.live.identity()}`;
    this.ballots.clear();
    this.hostIdentity = this.live.identity();
    this.poll.set({
      id, question: text, options: choices,
      counts: choices.map(() => 0), open: true, myVote: null,
    });
    await this.live.publish(POLL_TOPIC, {
      action: 'open', id, question: text, options: choices,
    });
  }

  async vote(index: number): Promise<void> {
    const poll = this.poll();
    if (!poll || !poll.open || index < 0 || index >= poll.options.length) return;
    this.poll.set({ ...poll, myVote: index });
    // Straight to the teacher, not to the room.
    await this.live.publish(VOTE_TOPIC, { id: poll.id, index }, [this.hostIdentity]);
  }

  /** Publishing the tally is the teacher's decision — a live count steers the vote. */
  async publishTally(close: boolean): Promise<void> {
    const poll = this.poll();
    if (!poll) return;
    const counts = this.tally(poll.options.length);
    this.poll.set({ ...poll, counts, open: !close });
    await this.live.publish(POLL_TOPIC, {
      action: close ? 'close' : 'tally', id: poll.id, counts,
    });
  }

  async endPoll(): Promise<void> {
    this.poll.set(null);
    this.ballots.clear();
    await this.live.publish(POLL_TOPIC, { action: 'clear' });
  }

  private tally(size: number): number[] {
    const counts = new Array<number>(size).fill(0);
    // one ballot per identity: a second vote replaces the first, never adds to it
    for (const index of this.ballots.values()) {
      if (index >= 0 && index < size) counts[index] += 1;
    }
    return counts;
  }

  private onPoll(data: Record<string, unknown>, from: string) {
    const action = String(data['action'] ?? '');

    if (action === 'clear') {
      this.poll.set(null);
      return;
    }

    if (action === 'open') {
      const options = Array.isArray(data['options'])
        ? data['options'].map(String).slice(0, MAX_OPTIONS)
        : [];
      const question = String(data['question'] ?? '').trim();
      if (!question || options.length < 2) return;
      this.hostIdentity = from;
      this.poll.set({
        id: String(data['id'] ?? ''), question, options,
        counts: options.map(() => 0), open: true, myVote: null,
      });
      return;
    }

    const poll = this.poll();
    // A tally for a poll we are not looking at is stale — ignore it rather than
    // overwriting the current question with another one's numbers.
    if (!poll || poll.id !== String(data['id'] ?? '')) return;
    const counts = Array.isArray(data['counts'])
      ? data['counts'].map((n) => Number(n) || 0)
      : poll.counts;
    this.poll.set({ ...poll, counts, open: action !== 'close' });
  }

  private onVote(data: Record<string, unknown>, from: string) {
    const poll = this.poll();
    // Only the browser that opened the poll counts, and only for its own poll.
    if (!poll || !from || poll.id !== String(data['id'] ?? '')) return;
    if (this.hostIdentity !== this.live.identity()) return;
    const index = Number(data['index']);
    if (!Number.isInteger(index)) return;
    this.ballots.set(from, index);
  }

  // -------------------------------------------------------------------- Q&A

  async ask(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    const id = `q${this.seq++}-${this.live.identity()}`;
    await this.live.publish(QA_TOPIC, { action: 'ask', id, text: trimmed });
    this.addQuestion(id, 'شما', trimmed);
  }

  async markAnswered(id: string): Promise<void> {
    this.questions.update((list) =>
      list.map((q) => (q.id === id ? { ...q, answered: true } : q)),
    );
    await this.live.publish(QA_TOPIC, { action: 'answered', id });
  }

  private onQuestion(data: Record<string, unknown>, from: { identity: string; name?: string } | undefined) {
    const id = String(data['id'] ?? '');
    if (!id) return;

    if (String(data['action']) === 'answered') {
      this.questions.update((list) =>
        list.map((q) => (q.id === id ? { ...q, answered: true } : q)),
      );
      return;
    }

    const text = String(data['text'] ?? '').trim().slice(0, 500);
    if (!text) return;
    this.addQuestion(id, from?.name?.trim() || from?.identity || 'ناشناس', text);
  }

  private addQuestion(id: string, from: string, text: string) {
    this.questions.update((list) =>
      list.some((q) => q.id === id) ? list : [...list, { id, from, text, answered: false }],
    );
  }
}
