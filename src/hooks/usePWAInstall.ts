import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type InstallCapability = 'native' | 'ios-safari' | 'manual';

export interface PWAInstallState {
  /** Whether the app is currently running as an installed standalone PWA */
  isStandalone: boolean;
  /** Whether the user has explicitly dismissed the install banner */
  isDismissed: boolean;
  /** Whether the app was just installed via the native prompt */
  isInstalled: boolean;
  /** Whether a native Chromium beforeinstallprompt event is ready */
  canPromptInstall: boolean;
  /** Whether the user appears to be on iOS Safari (manual Add to Home Screen) */
  isIOSSafari: boolean;
  /** Best honest install flow available in this browser */
  capability: InstallCapability;
  /** Trigger the real browser install prompt when available */
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  /** Persist user dismissal in localStorage */
  dismiss: () => void;
}

const DISMISS_STORAGE_KEY = 'vidforge_pwa_dismissed';
const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

// Capture early beforeinstallprompt events fired before React mounts useEffect.
let earlyDeferredPrompt: BeforeInstallPromptEvent | null = null;
const earlyPromptListeners = new Set<(event: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    earlyDeferredPrompt = event as BeforeInstallPromptEvent;
    earlyPromptListeners.forEach((listener) => listener(earlyDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    earlyDeferredPrompt = null;
    earlyPromptListeners.forEach((listener) => listener(null));
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
    if (window.matchMedia('(display-mode: window-controls-overlay)').matches) return true;
  } catch {
    // Ignore matchMedia errors in older browsers
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true;
}

function detectIOSSafari(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOSDevice =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOSDevice) return false;
  // Exclude iOS third-party browsers that use different share/install menus or lack A2HS prompt
  const isOtherIOSBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  return !isOtherIOSBrowser;
}

function readDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;

    // Migrate legacy indefinite boolean dismissal so users stuck from older versions recover cleanly
    if (raw === 'true') {
      window.localStorage.removeItem(DISMISS_STORAGE_KEY);
      return false;
    }

    const dismissedUntil = Number(raw);
    if (!Number.isFinite(dismissedUntil) || Date.now() >= dismissedUntil) {
      window.localStorage.removeItem(DISMISS_STORAGE_KEY);
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function writeDismissedCooldown(): void {
  try {
    window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_COOLDOWN_MS));
  } catch {
    // Ignore storage errors
  }
}

export function usePWAInstall(): PWAInstallState {
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [isDismissed, setIsDismissed] = useState<boolean>(() => readDismissed());
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => earlyDeferredPrompt
  );
  const [isIOSSafari, setIsIOSSafari] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsStandalone(detectStandalone());
    setIsIOSSafari(detectIOSSafari());
    setIsDismissed(readDismissed());
    if (earlyDeferredPrompt) {
      setDeferredPrompt(earlyDeferredPrompt);
    }

    const handleEarlyPromptChange = (event: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(event);
    };
    earlyPromptListeners.add(handleEarlyPromptChange);

    const handleAppInstalled = () => {
      earlyDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      setIsDismissed(false);
    };

    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQueries: MediaQueryList[] = [];
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsStandalone(true);
        earlyDeferredPrompt = null;
        setDeferredPrompt(null);
      }
    };

    for (const query of [
      '(display-mode: standalone)',
      '(display-mode: minimal-ui)',
      '(display-mode: window-controls-overlay)',
    ]) {
      try {
        const mq = window.matchMedia(query);
        if (typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', handleDisplayModeChange);
          mediaQueries.push(mq);
        }
      } catch {
        // Ignore unsupported media queries
      }
    }

    return () => {
      earlyPromptListeners.delete(handleEarlyPromptChange);
      window.removeEventListener('appinstalled', handleAppInstalled);
      for (const mq of mediaQueries) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', handleDisplayModeChange);
        }
      }
    };
  }, []);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    writeDismissedCooldown();
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt || earlyDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      // Deferred prompt events can only be consumed once
      earlyDeferredPrompt = null;
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setIsDismissed(false);
      }
      return outcome;
    } catch {
      earlyDeferredPrompt = null;
      setDeferredPrompt(null);
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const capability: InstallCapability = deferredPrompt
    ? 'native'
    : isIOSSafari
      ? 'ios-safari'
      : 'manual';

  return {
    isStandalone,
    isDismissed,
    isInstalled,
    canPromptInstall: Boolean(deferredPrompt),
    isIOSSafari,
    capability,
    promptInstall,
    dismiss,
  };
}
