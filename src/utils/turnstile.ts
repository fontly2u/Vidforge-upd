export interface PublicSecurityConfig {
  turnstileEnabled: boolean;
  siteKey: string | null;
}

export interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  appearance?: 'always' | 'execute' | 'interaction-only';
  execution?: 'render' | 'execute';
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: (errorCode?: string) => void;
  'timeout-callback'?: () => void;
}

export interface TurnstileGlobalApi {
  render: (container: HTMLElement | string, options: TurnstileRenderOptions) => string;
  execute: (containerOrId: HTMLElement | string, options?: TurnstileRenderOptions) => void;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileGlobalApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TURNSTILE_SCRIPT_ID = 'vf-turnstile-api-script';

let configPromise: Promise<PublicSecurityConfig> | null = null;
let cachedConfig: PublicSecurityConfig | null = null;
let scriptPromise: Promise<TurnstileGlobalApi> | null = null;

function getFallbackSiteKey(): string | null {
  try {
    const key = import.meta.env?.VITE_TURNSTILE_SITE_KEY?.trim();
    return key ? key : null;
  } catch {
    return null;
  }
}

export async function fetchPublicSecurityConfig(): Promise<PublicSecurityConfig> {
  if (typeof window === 'undefined') {
    return { turnstileEnabled: false, siteKey: null };
  }

  if (cachedConfig) {
    return cachedConfig;
  }

  if (configPromise) {
    return configPromise;
  }

  configPromise = (async () => {
    try {
      const response = await fetch('/api/security-config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });

      if (response.ok) {
        const data = (await response.json()) as Partial<PublicSecurityConfig>;
        const siteKey =
          typeof data?.siteKey === 'string' && data.siteKey.trim().length > 0
            ? data.siteKey.trim()
            : null;
        const result: PublicSecurityConfig = {
          turnstileEnabled: Boolean(data?.turnstileEnabled && siteKey),
          siteKey: Boolean(data?.turnstileEnabled && siteKey) ? siteKey : null,
        };
        cachedConfig = result;
        return result;
      }
    } catch {
      // Network/offline error: fall back below without permanently poisoning cache
    }

    const fallbackKey = getFallbackSiteKey();
    return {
      turnstileEnabled: Boolean(fallbackKey),
      siteKey: fallbackKey,
    };
  })().finally(() => {
    configPromise = null;
  });

  return configPromise;
}

export function loadTurnstileScript(): Promise<TurnstileGlobalApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Verification can only run in a browser session.'));
  }

  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }

  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise<TurnstileGlobalApi>((resolve, reject) => {
    let settled = false;

    const cleanupFailure = (err: Error) => {
      if (settled) return;
      settled = true;
      scriptPromise = null;
      reject(err);
    };

    const resolveReady = () => {
      if (settled) return;
      if (window.turnstile) {
        settled = true;
        resolve(window.turnstile);
        return;
      }
      // Poll briefly in case onload fired slightly before global initialization
      let attempts = 0;
      const poll = window.setInterval(() => {
        attempts += 1;
        if (window.turnstile) {
          window.clearInterval(poll);
          if (!settled) {
            settled = true;
            resolve(window.turnstile);
          }
        } else if (attempts >= 40) {
          window.clearInterval(poll);
          cleanupFailure(
            new Error('Human verification could not initialize. Please refresh and try again.')
          );
        }
      }, 100);
    };

    const timeoutId = window.setTimeout(() => {
      cleanupFailure(
        new Error('Human verification timed out while loading. Please check your connection and retry.')
      );
    }, 12_000);

    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (window.turnstile) {
        window.clearTimeout(timeoutId);
        resolveReady();
        return;
      }
      existing.addEventListener(
        'load',
        () => {
          window.clearTimeout(timeoutId);
          resolveReady();
        },
        { once: true }
      );
      existing.addEventListener(
        'error',
        () => {
          window.clearTimeout(timeoutId);
          existing.remove();
          cleanupFailure(
            new Error('Unable to load verification service. Please check your connection or ad blocker.')
          );
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      window.clearTimeout(timeoutId);
      resolveReady();
    };

    script.onerror = () => {
      window.clearTimeout(timeoutId);
      script.remove();
      cleanupFailure(
        new Error('Unable to load verification service. Please check your connection or ad blocker.')
      );
    };

    document.head.appendChild(script);
  });

  return scriptPromise;
}
