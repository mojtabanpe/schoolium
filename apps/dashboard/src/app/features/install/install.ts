import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { HlmButton } from '@schoolium/button';
import { AppIcon } from '@schoolium/ui';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

@Component({
  selector: 'gam-install',
  imports: [CommonModule, HlmButton, AppIcon],
  templateUrl: './install.html',
})
export class Install implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  protected readonly activeTab = signal<'android' | 'ios' | 'desktop'>(
    'android',
  );
  protected readonly deferredPrompt = signal<BeforeInstallPromptEvent | null>(
    null,
  );
  protected readonly isInstalled = signal(false);
  protected readonly linkCopied = signal(false);

  protected readonly isStandalone = computed(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    )
      return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });

  protected readonly isIos = computed(() => {
    if (typeof navigator === 'undefined') return false;
    return /iPhone|iPad|iPod/i.test(navigator.userAgent);
  });

  protected readonly isAndroid = computed(() => {
    if (typeof navigator === 'undefined') return false;
    return /Android/i.test(navigator.userAgent);
  });

  ngOnInit() {
    // Detect default tab based on user's device
    if (this.isIos()) {
      this.activeTab.set('ios');
    } else if (this.isAndroid()) {
      this.activeTab.set('android');
    } else {
      this.activeTab.set('desktop');
    }

    if (this.isStandalone()) {
      this.isInstalled.set(true);
    }

    if (typeof window !== 'undefined') {
      const handleBeforeInstall = (e: Event) => {
        e.preventDefault();
        this.deferredPrompt.set(e as BeforeInstallPromptEvent);
      };

      const handleAppInstalled = () => {
        this.isInstalled.set(true);
        this.deferredPrompt.set(null);
      };

      window.addEventListener('beforeinstallprompt', handleBeforeInstall);
      window.addEventListener('appinstalled', handleAppInstalled);

      this.destroyRef.onDestroy(() => {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
        window.removeEventListener('appinstalled', handleAppInstalled);
      });
    }
  }

  protected async promptInstallPwa() {
    const promptEvent = this.deferredPrompt();
    if (!promptEvent) return;

    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      this.isInstalled.set(true);
    }
    this.deferredPrompt.set(null);
  }

  protected copyDashboardUrl() {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.origin);
      this.linkCopied.set(true);
      setTimeout(() => this.linkCopied.set(false), 2500);
    }
  }
}
