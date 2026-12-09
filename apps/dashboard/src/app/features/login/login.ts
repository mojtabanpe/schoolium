import { Component, computed, inject, OnDestroy, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import { AuthService } from '../../core/services/auth';
import { defaultHomePath } from '../../shared/navigation';

/** Which way in is on screen. Password is the default; staff have no other. */
type Mode = 'password' | 'code';

@Component({
  selector: 'gam-login',
  imports: [ReactiveFormsModule, HlmInput, HlmButton, HlmLabel],
  templateUrl: './login.html',
})
export class Login implements OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly mode = signal<Mode>('password');
  /** Set once a code has been asked for: the screen then takes the code itself. */
  protected readonly codeSent = signal(false);
  /** Seconds until another code may be asked for, counted down on screen. */
  protected readonly resendIn = signal(0);
  private resendTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly form = this.fb.group({
    username: ['', Validators.required],
    password: ['', Validators.required],
  });

  /** Ten or more digits in any of the shapes the API normalises; it has the real rule. */
  protected readonly codeForm = this.fb.group({
    phone: [
      '',
      [Validators.required, Validators.pattern(/^[\d+\s()-]{10,20}$/)],
    ],
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
  });

  protected readonly canAskForCode = computed(() => this.resendIn() === 0);

  ngOnDestroy() {
    this.stopCountdown();
  }

  protected setMode(mode: Mode) {
    this.mode.set(mode);
    this.error.set(null);
  }

  protected async submit() {
    if (this.form.invalid) return;
    this.loading.set(true);
    this.error.set(null);
    const { username, password } = this.form.value;
    const result = await this.auth.signIn(username!, password!);
    this.loading.set(false);
    if (result.error) {
      this.error.set(result.error);
    } else {
      this.router.navigate([defaultHomePath(this.auth.role())]);
    }
  }

  protected async enterDemo() {
    this.loading.set(true);
    this.error.set(null);
    const result = await this.auth.signInDemo();
    this.loading.set(false);
    if (result.error) {
      this.error.set(result.error);
    } else {
      this.router.navigate(['/dashboard']);
    }
  }

  protected async requestCode() {
    const phone = this.codeForm.controls.phone;
    if (phone.invalid) {
      phone.markAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    const result = await this.auth.requestLoginCode(phone.value!);
    this.loading.set(false);
    if (result.error) {
      this.error.set(result.error);
      return;
    }
    this.codeSent.set(true);
    this.startCountdown(result.resendAfterSeconds);
  }

  protected async submitCode() {
    if (this.codeForm.invalid) return;
    this.loading.set(true);
    this.error.set(null);
    const { phone, code } = this.codeForm.value;
    const result = await this.auth.signInWithLoginCode(phone!, code!);
    this.loading.set(false);
    if (result.error) {
      this.error.set(result.error);
    } else {
      this.router.navigate([defaultHomePath(this.auth.role())]);
    }
  }

  /** Lets the family correct a mistyped number without reloading the page. */
  protected editPhone() {
    this.codeSent.set(false);
    this.codeForm.controls.code.reset('');
    this.error.set(null);
  }

  private startCountdown(seconds: number) {
    this.stopCountdown();
    this.resendIn.set(seconds);
    this.resendTimer = setInterval(() => {
      const left = this.resendIn() - 1;
      this.resendIn.set(Math.max(0, left));
      if (left <= 0) this.stopCountdown();
    }, 1000);
  }

  private stopCountdown() {
    if (this.resendTimer) clearInterval(this.resendTimer);
    this.resendTimer = null;
  }
}
