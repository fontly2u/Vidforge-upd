import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  fetchPublicSecurityConfig,
  loadTurnstileScript,
  PublicSecurityConfig,
  TurnstileGlobalApi,
} from '../utils/turnstile.ts';

export interface TurnstileChallengeHandle {
  requestToken: () => Promise<string | null>;
  reset: () => void;
}

interface TurnstileChallengeProps {
  action: string;
}

interface PendingTokenRequest {
  resolve: (token: string) => void;
  reject: (err: Error) => void;
  timeoutId: number;
}

export const TurnstileChallenge = forwardRef<TurnstileChallengeHandle, TurnstileChallengeProps>(
  ({ action }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const widgetIdRef = useRef<string | null>(null);
    const turnstileApiRef = useRef<TurnstileGlobalApi | null>(null);
    const configRef = useRef<PublicSecurityConfig | null>(null);
    const hasUsedWidgetRef = useRef(false);
    const pendingRef = useRef<PendingTokenRequest | null>(null);
    const [isChallengeVisible, setIsChallengeVisible] = useState(false);

    const clearPending = useCallback(() => {
      if (pendingRef.current) {
        window.clearTimeout(pendingRef.current.timeoutId);
        pendingRef.current = null;
      }
      setIsChallengeVisible(false);
    }, []);

    const rejectPending = useCallback(
      (message: string) => {
        const pending = pendingRef.current;
        clearPending();
        if (pending) {
          pending.reject(new Error(message));
        }
      },
      [clearPending]
    );

    const ensureWidget = useCallback(
      async (siteKey: string): Promise<{ api: TurnstileGlobalApi; widgetId: string }> => {
        const api = await loadTurnstileScript();
        turnstileApiRef.current = api;

        if (widgetIdRef.current) {
          return { api, widgetId: widgetIdRef.current };
        }

        const container = containerRef.current;
        if (!container) {
          throw new Error('Verification container is not ready. Please try again.');
        }

        const widgetId = api.render(container, {
          sitekey: siteKey,
          action,
          theme: 'dark',
          appearance: 'interaction-only',
          execution: 'execute',
          callback: (token: string) => {
            hasUsedWidgetRef.current = true;
            const pending = pendingRef.current;
            clearPending();
            if (pending) {
              pending.resolve(token);
            }
          },
          'expired-callback': () => {
            hasUsedWidgetRef.current = true;
            rejectPending('Verification expired. Please try submitting again.');
          },
          'error-callback': () => {
            hasUsedWidgetRef.current = true;
            rejectPending(
              'Human verification failed or was interrupted. Please try submitting again.'
            );
          },
          'timeout-callback': () => {
            hasUsedWidgetRef.current = true;
            rejectPending('Human verification timed out. Please try submitting again.');
          },
        });

        widgetIdRef.current = widgetId;
        return { api, widgetId };
      },
      [action, clearPending, rejectPending]
    );

    useEffect(() => {
      let mounted = true;
      void fetchPublicSecurityConfig().then((cfg) => {
        if (!mounted) return;
        configRef.current = cfg;
        if (cfg.turnstileEnabled && cfg.siteKey) {
          // Pre-warm script quietly so first submit feels instant
          void loadTurnstileScript().catch(() => {
            // Will surface cleanly if still unreachable at submit time
          });
        }
      });

      return () => {
        mounted = false;
        if (pendingRef.current) {
          window.clearTimeout(pendingRef.current.timeoutId);
          pendingRef.current = null;
        }
        if (widgetIdRef.current && turnstileApiRef.current) {
          try {
            turnstileApiRef.current.remove(widgetIdRef.current);
          } catch {
            // Ignore teardown errors
          }
          widgetIdRef.current = null;
        }
      };
    }, []);

    const reset = useCallback(() => {
      if (widgetIdRef.current && turnstileApiRef.current) {
        try {
          turnstileApiRef.current.reset(widgetIdRef.current);
          hasUsedWidgetRef.current = false;
        } catch {
          // Ignore reset errors
        }
      }
      setIsChallengeVisible(false);
    }, []);

    const requestToken = useCallback(async (): Promise<string | null> => {
      const cfg =
        configRef.current && configRef.current.turnstileEnabled
          ? configRef.current
          : await fetchPublicSecurityConfig();
      configRef.current = cfg;

      if (!cfg.turnstileEnabled || !cfg.siteKey) {
        return null;
      }

      if (pendingRef.current) {
        rejectPending('Verification was restarted. Please try again.');
      }

      const { api, widgetId } = await ensureWidget(cfg.siteKey);

      if (hasUsedWidgetRef.current) {
        try {
          api.reset(widgetId);
          hasUsedWidgetRef.current = false;
        } catch {
          // Proceed to execute
        }
      }

      setIsChallengeVisible(true);

      return new Promise<string>((resolve, reject) => {
        const timeoutId = window.setTimeout(() => {
          hasUsedWidgetRef.current = true;
          rejectPending('Human verification timed out. Please try submitting again.');
        }, 60_000);

        pendingRef.current = { resolve, reject, timeoutId };

        try {
          api.execute(widgetId);
        } catch {
          clearPending();
          reject(new Error('Could not start human verification. Please refresh and try again.'));
        }
      });
    }, [clearPending, ensureWidget, rejectPending]);

    useImperativeHandle(
      ref,
      () => ({
        requestToken,
        reset,
      }),
      [requestToken, reset]
    );

    return (
      <div className={isChallengeVisible ? 'pt-1' : 'h-0 overflow-hidden'}>
        <div ref={containerRef} data-turnstile-action={action} />
      </div>
    );
  }
);

TurnstileChallenge.displayName = 'TurnstileChallenge';
