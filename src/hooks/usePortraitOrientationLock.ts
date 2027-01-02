import { useEffect } from 'react';

interface LockableScreenOrientation {
  lock?: (orientation: string) => Promise<void>;
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return true;
  if (typeof window.matchMedia !== 'function') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  );
}

function tryLockPortrait(): void {
  if (!isStandalonePwa()) return;
  const orientation = window.screen?.orientation as LockableScreenOrientation | undefined;
  if (!orientation || typeof orientation.lock !== 'function') return;
  try {
    const result = orientation.lock('portrait');
    if (result && typeof result.catch === 'function') {
      result.catch(() => {
        // Gracefully ignore browsers/contexts that do not permit runtime orientation locking.
      });
    }
  } catch {
    // Gracefully ignore unsupported Screen Orientation API implementations.
  }
}

/**
 * Reinforces portrait orientation for installed standalone PWA sessions where the
 * Screen Orientation API allows it. Does not affect desktop browser resizing.
 */
export function usePortraitOrientationLock(): void {
  useEffect(() => {
    tryLockPortrait();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tryLockPortrait();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);
}
