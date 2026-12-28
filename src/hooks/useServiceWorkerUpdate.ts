import { useState, useEffect, useCallback, useRef } from 'react';

export interface ServiceWorkerUpdateState {
  /** True when a new service worker version is installed and waiting to activate */
  updateAvailable: boolean;
  /** True while the user postponed the update prompt for this session */
  updateDismissed: boolean;
  /** True after user clicked Update and we are waiting for controllerchange reload */
  isUpdating: boolean;
  /** Activate the waiting service worker and safely reload once active */
  applyUpdate: () => void;
  /** Postpone the update prompt for the current session without interrupting work */
  dismissUpdate: () => void;
}

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Registers /sw.js once and manages safe, user-controlled update activation.
 * Never forces a reload while a creator is actively working on a transcript.
 */
export function useServiceWorkerUpdate(): ServiceWorkerUpdateState {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingRef = useRef(false);
  const notifiedRef = useRef(false);
  const userApprovedUpdateRef = useRef(false);

  const markUpdateReady = useCallback((worker: ServiceWorker | null) => {
    if (!worker || notifiedRef.current) return;
    waitingWorkerRef.current = worker;
    notifiedRef.current = true;
    setUpdateAvailable(true);
    setUpdateDismissed(false);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext) return;

    let cancelled = false;
    let registrationRef: ServiceWorkerRegistration | null = null;
    let updateInterval: number | null = null;

    const handleControllerChange = () => {
      // Only reload when the user explicitly approved the update
      if (!userApprovedUpdateRef.current) return;
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && registrationRef) {
        registrationRef.update().catch(() => {
          // Ignore offline/transient update check errors
        });
      }
    };

    const watchInstallingWorker = (worker: ServiceWorker) => {
      worker.addEventListener('statechange', () => {
        if (cancelled) return;
        // Only prompt when an older SW already controls the page (true update, not first install)
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          markUpdateReady(worker);
        }
      });
    };

    const handleUpdateFound = () => {
      if (!registrationRef || !registrationRef.installing) return;
      watchInstallingWorker(registrationRef.installing);
    };

    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        if (cancelled) return;
        registrationRef = registration;

        // Detect an already-waiting service worker from a previous visit
        if (registration.waiting && navigator.serviceWorker.controller) {
          markUpdateReady(registration.waiting);
        }

        if (registration.installing) {
          watchInstallingWorker(registration.installing);
        }

        registration.addEventListener('updatefound', handleUpdateFound);
        navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        updateInterval = window.setInterval(() => {
          registration.update().catch(() => {
            // Ignore offline/transient update check errors
          });
        }, UPDATE_CHECK_INTERVAL_MS);
      } catch {
        // Silently ignore registration failures in restricted browser contexts
      }
    };

    register();

    return () => {
      cancelled = true;
      if (updateInterval !== null) {
        window.clearInterval(updateInterval);
      }
      if (registrationRef) {
        registrationRef.removeEventListener('updatefound', handleUpdateFound);
      }
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [markUpdateReady]);

  const applyUpdate = useCallback(() => {
    const waiting = waitingWorkerRef.current;
    if (!waiting) {
      window.location.reload();
      return;
    }
    userApprovedUpdateRef.current = true;
    setIsUpdating(true);
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }, []);

  const dismissUpdate = useCallback(() => {
    setUpdateDismissed(true);
  }, []);

  return {
    updateAvailable,
    updateDismissed,
    isUpdating,
    applyUpdate,
    dismissUpdate,
  };
}
