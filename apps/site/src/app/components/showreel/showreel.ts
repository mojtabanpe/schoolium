import {
  Component,
  ElementRef,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';

@Component({
  selector: 'gam-showreel',
  templateUrl: './showreel.html',
  styleUrl: './showreel.scss',
})
export class ShowreelComponent {
  private player = viewChild<ElementRef<HTMLVideoElement>>('player');

  /** Empty until a school configures a real promo video URL; hides section when null. */
  readonly videoUrl = signal<string | null>(null);
  started = signal(false);
  playing = signal(false);

  play(): void {
    const video = this.player()?.nativeElement;
    if (!video) return;
    this.started.set(true);
    if (video.ended) video.currentTime = 0;
    void video.play();
  }

  onEnded(): void {
    this.playing.set(false);
  }

  constructor() {
    afterNextRender(() => {
      const video = this.player()?.nativeElement;
      if (!video) return;
      new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting && !video.paused) video.pause();
        },
        { threshold: 0.25 },
      ).observe(video);
    });
  }
}
