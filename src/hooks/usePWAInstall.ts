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

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
    if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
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
    return window.localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function usePWAInstall(): PWAInstallState {
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [isDismissed, setIsDismissed] = useState<boolean>(() => readDismissed());
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOSSafari, setIsIOSSafari] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsStandalone(detectStandalone());
    setIsIOSSafari(detectIOSSafari());
    setIsDismissed(readDismissed());

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
      setIsStandalone(true);
      try {
        window.localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
      } catch {
        // Ignore storage errors
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    let mediaQuery: MediaQueryList | null = null;
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsStandalone(true);
        setDeferredPrompt(null);
      }
    };

    try {
      mediaQuery = window.matchMedia('(display-mode: standalone)');
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleDisplayModeChange);
      }
    } catch {
      mediaQuery = null;
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, []);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      // Deferred prompt events can only be consumed once
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        try {
          window.localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
        } catch {
          // Ignore storage errors
        }
      }
      return outcome;
    } catch {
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
