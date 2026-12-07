import { Injectable, signal } from '@angular/core';

export interface DeviceOption {
  id: string;
  label: string;
}

export type DeviceKind = 'audioinput' | 'videoinput' | 'audiooutput';

const STORE_KEY = 'gam.room.devices';

/**
 * The microphone, the camera, the speaker, and — more usefully — why one of
 * them is not working.
 *
 * "چرا صدایم نمی‌آید؟" has half a dozen causes that look identical from inside
 * the meeting: a denied permission, no device at all, another program holding
 * the microphone, a device that was unplugged after it was chosen. The browser
 * distinguishes them by the name of the error it throws, and that name is the
 * only thing standing between a specific instruction and "مشکلی پیش آمد".
 */
@Injectable({ providedIn: 'root' })
export class DevicesService {
  readonly mics = signal<DeviceOption[]>([]);
  readonly cams = signal<DeviceOption[]>([]);
  readonly speakers = signal<DeviceOption[]>([]);

  readonly micId = signal<string>('');
  readonly camId = signal<string>('');
  readonly speakerId = signal<string>('');
  /** Preferred camera direction on phones/tablets (`user` = selfie, `environment` = rear). */
  readonly facingMode = signal<'user' | 'environment'>('user');

  /** playback volume for everyone else's audio, 0..1 */
  readonly volume = signal(1);
  /**
   * Local-only selfie mirror. Off by default so a teacher filming a physical
   * whiteboard sees readable text matching what the class receives.
   */
  readonly mirrorSelf = signal(false);
  /**
   * Flips our camera feed horizontally for everyone in the room (compensates for
   * webcams/phones whose driver sends a horizontally mirrored stream).
   */
  readonly flipCamera = signal(false);

  /** live microphone level while the test is running, 0..1 */
  readonly level = signal(0);
  readonly testing = signal(false);
  readonly preview = signal<MediaStream | null>(null);
  /** what is wrong, in words the person can act on */
  readonly problem = signal<string | null>(null);

  /** Firefox has no setSinkId: there the speaker is the operating system's business */
  readonly canPickSpeaker = typeof HTMLMediaElement !== 'undefined'
    && 'setSinkId' in HTMLMediaElement.prototype;

  private audioContext: AudioContext | null = null;
  private frame = 0;

  constructor() {
    this.restore();
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      // a headset plugged in mid-lesson should appear in the list without a reload
      navigator.mediaDevices.addEventListener('devicechange', () => void this.refresh());
    }
  }

  /**
   * Device labels are hidden until the browser has granted access once — before
   * that, `enumerateDevices` returns entries named "". So the list is worth
   * re-reading after the test has run, not only on the way in.
   */
  async refresh(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);

    this.mics.set(this.optionsOf(all, 'audioinput', 'میکروفون'));
    this.cams.set(this.optionsOf(all, 'videoinput', 'دوربین'));
    this.speakers.set(this.optionsOf(all, 'audiooutput', 'بلندگو'));

    // a device that was chosen and then unplugged has to stop being the choice,
    // or every join fails on a constraint nobody can see
    this.forget(this.micId, this.mics());
    this.forget(this.camId, this.cams());
    this.forget(this.speakerId, this.speakers());
  }

  choose(kind: DeviceKind, id: string) {
    if (kind === 'audioinput') this.micId.set(id);
    if (kind === 'videoinput') this.camId.set(id);
    if (kind === 'audiooutput') this.speakerId.set(id);
    this.persist();
  }

  setVolume(value: number) {
    this.volume.set(Math.min(1, Math.max(0, value)));
    this.persist();
  }

  setMirrorSelf(value: boolean) {
    this.mirrorSelf.set(value);
    this.persist();
  }

  setFlipCamera(value: boolean) {
    this.flipCamera.set(value);
    this.persist();
  }

  toggleFacingMode(): 'user' | 'environment' {
    const next = this.facingMode() === 'user' ? 'environment' : 'user';
    this.facingMode.set(next);
    return next;
  }

  /** Returns the next camera deviceId when more than one camera is available. */
  nextCameraId(): string | null {
    const list = this.cams();
    if (list.length < 2) return null;
    const current = this.camId();
    const index = list.findIndex((d) => d.id === current);
    const next = list[(index + 1) % list.length];
    return next?.id ?? null;
  }

  /** `undefined` rather than `''`: an empty deviceId is a constraint that matches nothing */
  constraints(): { audio: MediaTrackConstraints | true; video: MediaTrackConstraints | true } {
    const mic = this.micId();
    const cam = this.camId();
    return {
      audio: mic ? { deviceId: { exact: mic } } : true,
      video: cam ? { deviceId: { exact: cam } } : { facingMode: this.facingMode() },
    };
  }

  // ---------------------------------------------------------- the equipment test

  async startTest(): Promise<void> {
    this.stopTest();
    this.problem.set(null);
    try {
      const { audio, video } = this.constraints();
      const stream = await navigator.mediaDevices.getUserMedia({ audio, video });
      this.preview.set(stream);
      this.testing.set(true);
      this.meter(stream);
      // now that permission exists the devices have names — read them again
      await this.refresh();
    } catch (error) {
      this.problem.set(explain(error));
    }
  }

  stopTest(): void {
    cancelAnimationFrame(this.frame);
    this.preview()?.getTracks().forEach((track) => track.stop());
    this.preview.set(null);
    this.testing.set(false);
    this.level.set(0);
    void this.audioContext?.close().catch(() => undefined);
    this.audioContext = null;
  }

  /** A short beep out of the chosen speaker — the only honest way to test output. */
  async testSpeaker(): Promise<void> {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = 440;
    gain.gain.value = 0.15 * this.volume();
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    setTimeout(() => {
      oscillator.stop();
      void context.close().catch(() => undefined);
    }, 500);
  }

  /**
   * A number is not enough here: someone whose microphone is muted in the
   * operating system sees a silent bar and concludes the site is broken. The
   * bar is paired with a reading of what it means in the template.
   */
  private meter(stream: MediaStream) {
    if (!stream.getAudioTracks().length) return;
    const context = new AudioContext();
    this.audioContext = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);

    const samples = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128) / 128);
      // ease downward so the bar reads as a level, not a flicker
      this.level.update((current) => Math.max(peak, current * 0.85));
      this.frame = requestAnimationFrame(tick);
    };
    tick();
  }

  // --------------------------------------------------------------------- store

  private optionsOf(all: MediaDeviceInfo[], kind: DeviceKind, fallback: string): DeviceOption[] {
    return all
      .filter((device) => device.kind === kind)
      .map((device, index) => ({
        id: device.deviceId,
        label: device.label || `${fallback} ${index + 1}`,
      }));
  }

  private forget(id: ReturnType<typeof signal<string>>, options: DeviceOption[]) {
    if (id() && !options.some((option) => option.id === id())) id.set('');
  }

  private restore() {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Record<string, unknown>;
      this.micId.set(String(raw['mic'] ?? ''));
      this.camId.set(String(raw['cam'] ?? ''));
      this.speakerId.set(String(raw['speaker'] ?? ''));
      const volume = Number(raw['volume']);
      if (Number.isFinite(volume)) this.volume.set(Math.min(1, Math.max(0, volume)));
      this.mirrorSelf.set(raw['mirrorSelf'] === true);
      this.flipCamera.set(raw['flipCamera'] === true);
    } catch {
      // a corrupt preference is not worth failing over — the defaults are fine
    }
  }

  private persist() {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        mic: this.micId(),
        cam: this.camId(),
        speaker: this.speakerId(),
        volume: this.volume(),
        mirrorSelf: this.mirrorSelf(),
        flipCamera: this.flipCamera(),
      }),
    );
  }
}

/** The browser knows exactly what went wrong; it just says it in `error.name`. */
export function explain(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
      return 'مرورگر اجازهٔ دسترسی به دوربین یا میکروفون را نداد. روی نشان قفل کنار آدرس سایت بزنید، دسترسی را «مجاز» کنید و صفحه را دوباره باز کنید.';
    case 'NotFoundError':
      return 'دوربین یا میکروفونی پیدا نشد. اگر هدست یا وب‌کم دارید وصلش کنید و دوباره امتحان کنید.';
    case 'NotReadableError':
      return 'دستگاه در اختیار برنامهٔ دیگری است. نرم‌افزارهای تماس تصویری دیگر (و تب‌های دیگر همین مرورگر) را ببندید و دوباره امتحان کنید.';
    case 'OverconstrainedError':
      return 'دستگاهی که انتخاب کرده بودید دیگر در دسترس نیست. از فهرست زیر یکی دیگر را انتخاب کنید.';
    case 'SecurityError':
      return 'این صفحه امن نیست و مرورگر اجازهٔ روشن‌کردن دوربین را نمی‌دهد. با آدرس https وارد شوید.';
    default:
      return 'دوربین یا میکروفون باز نشد. اتصال دستگاه و دسترسی مرورگر را بررسی کنید.';
  }
}
