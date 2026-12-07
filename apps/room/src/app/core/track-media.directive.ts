import {
  Directive,
  ElementRef,
  effect,
  inject,
  input,
  OnDestroy,
} from '@angular/core';
import type { Track } from 'livekit-client';

/**
 * Mounts a livekit track's media element inside the host.
 *
 * `track.attach()` hands back a real `<video>`/`<audio>` element, so the element
 * cannot live in the template — it has to be appended, and detached again when
 * the track changes or the tile goes away, or the stream keeps running.
 */
@Directive({ selector: '[gamRoomTrackMedia]' })
export class TrackMedia implements OnDestroy {
  readonly gamRoomTrackMedia = input<Track | null>(null);
  /** mirror the local camera, the way every other call app does */
  readonly mirrored = input(false);
  /** playback level, 0..1 — the meeting's own volume control */
  readonly volume = input(1);

  private readonly host = inject(ElementRef<HTMLElement>);
  private attached: { track: Track; el: HTMLMediaElement } | null = null;

  constructor() {
    // kept apart from the attach effect: changing the volume must not tear the
    // element down and put it back, which would stutter the audio
    effect(() => {
      const volume = this.volume();
      if (this.attached) this.attached.el.volume = volume;
    });

    effect(() => {
      const mirrored = this.mirrored();
      if (this.attached?.el instanceof HTMLVideoElement) {
        this.attached.el.style.transform = mirrored ? 'scaleX(-1)' : '';
      }
    });

    effect(() => {
      const track = this.gamRoomTrackMedia();
      this.detach();
      if (!track) return;

      const el = track.attach();
      el.volume = this.volume();
      el.style.width = '100%';
      el.style.height = '100%';
      if (el instanceof HTMLVideoElement) {
        el.style.objectFit = 'cover';
        el.playsInline = true;
        el.style.transform = this.mirrored() ? 'scaleX(-1)' : '';
      }
      this.host.nativeElement.appendChild(el);
      this.attached = { track, el };
    });
  }

  ngOnDestroy() {
    this.detach();
  }

  /** detach from the track we actually attached to, not whatever the input holds now */
  private detach() {
    if (!this.attached) return;
    this.attached.track.detach(this.attached.el);
    this.attached.el.remove();
    this.attached = null;
  }
}
