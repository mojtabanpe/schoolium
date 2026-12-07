import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { DevicesService, type DeviceKind } from '../../../core/devices.service';

/**
 * Device pickers, shown both in the lobby and inside the meeting.
 *
 * In the lobby it runs its own preview stream so equipment can be checked
 * before anybody is watching; in the meeting the tracks are already live, so
 * the test is off and a choice is handed to `onSwitch` to be applied to the
 * running call.
 */
@Component({
  selector: 'gam-room-device-panel',
  templateUrl: './device-panel.html',
  styleUrl: './device-panel.scss',
})
export class DevicePanel {
  /** the lobby's pre-flight check: preview, level meter, test tone */
  readonly withTest = input(false);
  /** how a change reaches the live call; the lobby has no call yet */
  readonly onSwitch = input<((kind: DeviceKind, id: string) => void) | null>(null);
  /** optional front/rear camera toggle wired from the live call */
  readonly onFlipCamera = input<(() => void) | null>(null);

  protected readonly devices = inject(DevicesService);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('preview');
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    void this.devices.refresh();

    effect(() => {
      const element = this.video()?.nativeElement;
      if (element) element.srcObject = this.devices.preview();
    });

    // a preview left running keeps the camera light on after the person has
    // walked into the meeting, which reads as the site spying on them
    this.destroyRef.onDestroy(() => this.devices.stopTest());
  }

  protected choose(kind: DeviceKind, event: Event) {
    const id = (event.target as HTMLSelectElement).value;
    const apply = this.onSwitch();
    if (apply) apply(kind, id);
    else this.devices.choose(kind, id);

    // the preview has to follow the choice, or the test proves nothing
    if (this.withTest() && this.devices.testing()) void this.devices.startTest();
  }

  protected flipCamera() {
    const flip = this.onFlipCamera();
    if (flip) {
      flip();
      return;
    }
    this.devices.choose('videoinput', '');
    this.devices.toggleFacingMode();
    if (this.withTest() && this.devices.testing()) void this.devices.startTest();
  }

  protected setVolume(event: Event) {
    this.devices.setVolume(Number((event.target as HTMLInputElement).value) / 100);
  }

  /** what the level bar means, since a still bar has two very different causes */
  protected readonly levelHint = () => {
    if (!this.devices.testing()) return '';
    return this.devices.level() > 0.05
      ? 'صدا می‌رسد ✓'
      : 'صدایی شنیده نمی‌شود — حرف بزنید؛ اگر باز هم تکان نخورد میکروفون دیگری را امتحان کنید یا بی‌صدا بودنش را در ویندوز بررسی کنید.';
  };
}
