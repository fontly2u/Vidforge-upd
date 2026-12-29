import { useState, useEffect } from 'react';

/**
 * Tracks browser connectivity status using navigator.onLine and window events.
 * Safe during static prerendering (SSR) where window/navigator may be unavailable.
 */
export function useOnlineStatus(): boolean {
  // Always initialize to true so SSR (where navigator.onLine may be undefined)
  // and initial client render match without flashing a false offline banner.
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncOnlineStatus = () => {
      if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
        setIsOnline(navigator.onLine);
      } else {
        setIsOnline(true);
      }
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Sync after mount once browser connectivity state is established
    syncOnlineStatus();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
