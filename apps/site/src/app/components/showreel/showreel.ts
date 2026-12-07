import {
  Component,
  ElementRef,
  inject,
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
  private el = inject(ElementRef);
  private player = viewChild.required<ElementRef<HTMLVideoElement>>('player');

  /** true once the visitor has pressed play — native controls appear from then on */
  started = signal(false);
  playing = signal(false);

  play(): void {
    this.started.set(true);
    const video = this.player().nativeElement;
    if (video.ended) video.currentTime = 0;
    video.play();
  }

  onEnded(): void {
    this.playing.set(false);
  }

  constructor() {
    afterNextRender(() => {
      const reveal = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
            }
          });
        },
        { threshold: 0.15 }
      );
      this.el.nativeElement
        .querySelectorAll('.animate-on-scroll')
        .forEach((el: Element) => reveal.observe(el));

      // stop the soundtrack when the visitor scrolls away from the video
      const video = this.player().nativeElement;
      new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting && !video.paused) video.pause();
        },
        { threshold: 0.25 }
      ).observe(video);
    });
  }
}
