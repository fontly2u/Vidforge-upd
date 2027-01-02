import firebaseAppletConfig from '../firebase-applet-config.json' with { type: 'json' };
import { jsonResponse, verifyAdminRequest } from './firebaseAuthVerify.ts';

const DEFAULT_SITE_URL = 'https://vidforgehq.netlify.app';

export interface IntegrationCheckResult {
  providerId: string;
  name: string;
  status: 'connected' | 'not_connected' | 'configuration_incomplete' | 'permission_error';
  lastSyncAt?: string;
  lastError?: string;
  note: string;
  setupSteps: string[];
}

async function fetchGoogleOAuthAccessToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string
): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OAuth token refresh failed (${res.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('OAuth response did not include an access_token.');
  return data.access_token;
}

export async function handleIntegrationsRequest(
  request: Request,
  env: Record<string, string | undefined>
): Promise<Response> {
  const authCheck = await verifyAdminRequest(request.headers.get('authorization'), env);
  if (!authCheck.ok) {
    return jsonResponse({ error: { code: authCheck.code, message: authCheck.message } }, authCheck.status);
  }

  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'status';

  const gscClientId = (env.GSC_CLIENT_ID || '').trim();
  const gscClientSecret = (env.GSC_CLIENT_SECRET || '').trim();
  const gscRefreshToken = (env.GSC_REFRESH_TOKEN || '').trim();
  const gscSiteUrl = (env.GSC_SITE_URL || `${DEFAULT_SITE_URL}/`).trim();
  const ga4PropertyId = (env.GA4_PROPERTY_ID || '').trim();
  const saEmail = (env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const saPrivateKey = (env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').trim();
  const geminiKey = (env.GEMINI_API_KEY || '').trim();

  if (action === 'status' && request.method === 'GET') {
    const nowIso = new Date().toISOString();
    const integrations: IntegrationCheckResult[] = [
      {
        providerId: 'firebase',
        name: 'Firebase (Auth & Firestore)',
        status: 'connected',
        lastSyncAt: nowIso,
        note: `Dedicated VidForge project (${firebaseAppletConfig.projectId}) verified via your active Firebase ID token.`,
        setupSteps: [
          'Dedicated Firebase project provisioned separately from Qorli.',
          'Firestore rules deployed with public-read restricted to published articles.',
        ],
      },
      {
        providerId: 'gemini',
        name: 'Google Gemini API',
        status: geminiKey && geminiKey !== 'MY_GEMINI_API_KEY' ? 'connected' : 'configuration_incomplete',
        note:
          geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'
            ? 'Server-side GEMINI_API_KEY is present for Content Intelligence and Content Autopilot.'
            : 'GEMINI_API_KEY is missing in server environment variables.',
        setupSteps: [
          'Set GEMINI_API_KEY in AI Studio Secrets (dev) and Netlify Environment Variables (production).',
          'Never prefix with VITE_ or expose to client code.',
        ],
      },
    ];

    // Check Search Console status honestly
    if (!gscClientId || !gscClientSecret || !gscRefreshToken) {
      integrations.push({
        providerId: 'gsc',
        name: 'Google Search Console API',
        status: gscClientId || gscClientSecret || gscRefreshToken ? 'configuration_incomplete' : 'not_connected',
        note: 'OAuth refresh credentials are not configured yet. Search performance, sitemap submission, and URL inspection require setup.',
        setupSteps: [
          'Enable Google Search Console API in Google Cloud Console.',
          'Create an OAuth 2.0 client and grant scope https://www.googleapis.com/auth/webmasters for an account with verified access to vidforgehq.netlify.app.',
          'Store GSC_SITE_URL, GSC_CLIENT_ID, GSC_CLIENT_SECRET, and GSC_REFRESH_TOKEN in Netlify Environment Variables (server-side only).',
        ],
      });
    } else {
      try {
        const accessToken = await fetchGoogleOAuthAccessToken(gscClientId, gscClientSecret, gscRefreshToken);
        const siteRes = await fetch(
          `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscSiteUrl)}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (siteRes.ok) {
          integrations.push({
            providerId: 'gsc',
            name: 'Google Search Console API',
            status: 'connected',
            lastSyncAt: nowIso,
            note: `Verified access to Search Console property ${gscSiteUrl}.`,
            setupSteps: [],
          });
        } else {
          integrations.push({
            providerId: 'gsc',
            name: 'Google Search Console API',
            status: 'permission_error',
            lastError: `HTTP ${siteRes.status} verifying access to ${gscSiteUrl}.`,
            note: 'OAuth credentials refreshed, but the property could not be verified.',
            setupSteps: [
              'Confirm GSC_SITE_URL matches your verified Search Console property exactly (sc-domain: or https://...).',
              'Verify the OAuth user has Owner or Full permission on that property.',
            ],
          });
        }
      } catch (err) {
        integrations.push({
          providerId: 'gsc',
          name: 'Google Search Console API',
          status: 'permission_error',
          lastError: err instanceof Error ? err.message : 'GSC verification failed.',
          note: 'Unable to authenticate with Google Search Console.',
          setupSteps: ['Re-generate GSC_REFRESH_TOKEN and confirm client ID/secret match.'],
        });
      }
    }

    // Check GA4 Data API status honestly (client gtag is active; server Data API requires property ID + SA credentials)
    integrations.push({
      providerId: 'ga4',
      name: 'Google Analytics 4 Data API',
      status: ga4PropertyId && saEmail && saPrivateKey ? 'configuration_incomplete' : 'not_connected',
      note:
        ga4PropertyId && saEmail && saPrivateKey
          ? 'Environment variables detected; complete service-account JWT signing verification in Netlify to enable live Data API pulls.'
          : 'Client-side GA4 tracking (G-YRJTCJLYW6) is active. Server-side GA4 Data API reporting requires GA4_PROPERTY_ID and Google service account credentials.',
      setupSteps: [
        'Enable Google Analytics Data API in Google Cloud Console.',
        'Add a service account email as Viewer in GA4 Admin → Property Access Management.',
        'Configure GA4_PROPERTY_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL, and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY in Netlify Environment Variables.',
      ],
    });

    integrations.push({
      providerId: 'keyword_provider',
      name: 'Optional Third-Party Keyword Provider',
      status: 'not_connected',
      note: 'Optional paid keyword volume/difficulty provider is not configured. VidForge operates without fabricated volumes.',
      setupSteps: [
        'Connect an approved provider API later if exact third-party search volume estimates are desired.',
      ],
    });

    return jsonResponse({ ok: true, integrations });
  }

  // POST actions for Search Console (performance, submit-sitemap, inspect-url)
  if (request.method === 'POST') {
    if (!gscClientId || !gscClientSecret || !gscRefreshToken) {
      return jsonResponse(
        {
          error: {
            code: 'GSC_NOT_CONFIGURED',
            message: 'Google Search Console API credentials are not configured on the server.',
          },
        },
        503
      );
    }

    let body: Record<string, unknown> = {};
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } }, 400);
    }

    const postAction = String(body.action || action);
    try {
      const accessToken = await fetchGoogleOAuthAccessToken(gscClientId, gscClientSecret, gscRefreshToken);

      if (postAction === 'gsc_performance') {
        const startDate = String(body.startDate || '').slice(0, 10);
        const endDate = String(body.endDate || '').slice(0, 10);
        const dimensions = Array.isArray(body.dimensions) ? body.dimensions.slice(0, 3) : ['query'];
        const rowLimit = Math.min(250, Math.max(10, Number(body.rowLimit || 50)));

        const res = await fetch(
          `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscSiteUrl)}/searchAnalytics/query`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ startDate, endDate, dimensions, rowLimit }),
          }
        );
        const data = await res.json();
        if (!res.ok) {
          return jsonResponse({ error: { code: 'GSC_API_ERROR', message: JSON.stringify(data).slice(0, 300) } }, res.status);
        }
        return jsonResponse({ ok: true, data, fetchedAt: new Date().toISOString() });
      }

      if (postAction === 'gsc_submit_sitemap') {
        const sitemapUrl = String(body.sitemapUrl || `${DEFAULT_SITE_URL}/sitemap.xml`).trim();
        const allowedOrigin = new URL(DEFAULT_SITE_URL).origin;
        if (!sitemapUrl.startsWith(allowedOrigin)) {
          return jsonResponse({ error: { code: 'INVALID_URL', message: 'Sitemap URL must match the VidForge origin.' } }, 400);
        }
        const res = await fetch(
          `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscSiteUrl)}/sitemaps/${encodeURIComponent(sitemapUrl)}`,
          { method: 'PUT', headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) {
          const text = await res.text();
          return jsonResponse({ error: { code: 'GSC_API_ERROR', message: text.slice(0, 300) } }, res.status);
        }
        return jsonResponse({ ok: true, sitemapUrl, submittedAt: new Date().toISOString() });
      }

      if (postAction === 'gsc_inspect_url') {
        const inspectionUrl = String(body.url || '').trim();
        const allowedOrigin = new URL(DEFAULT_SITE_URL).origin;
        if (!inspectionUrl.startsWith(allowedOrigin)) {
          return jsonResponse({ error: { code: 'INVALID_URL', message: 'Inspection URL must match the VidForge origin.' } }, 400);
        }
        const res = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ inspectionUrl, siteUrl: gscSiteUrl }),
        });
        const data = await res.json();
        if (!res.ok) {
          return jsonResponse({ error: { code: 'GSC_INSPECT_ERROR', message: JSON.stringify(data).slice(0, 300) } }, res.status);
        }
        return jsonResponse({ ok: true, result: data, inspectedAt: new Date().toISOString() });
      }

      return jsonResponse({ error: { code: 'UNKNOWN_ACTION', message: 'Unsupported integration action.' } }, 400);
    } catch (err) {
      return jsonResponse(
        { error: { code: 'INTEGRATION_ERROR', message: err instanceof Error ? err.message : 'Integration request failed.' } },
        502
      );
    }
  }

  return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Unsupported method.' } }, 405);
}

/**
 * SSRF-safe live technical SEO diagnostics strictly confined to VidForge's configured origin.
 */
export async function handleDiagnosticsRequest(
  request: Request,
  env: Record<string, string | undefined>
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse({ error: { code: 'METHOD_NOT_ALLOWED', message: 'POST required.' } }, 405);
  }

  const authCheck = await verifyAdminRequest(request.headers.get('authorization'), env);
  if (!authCheck.ok) {
    return jsonResponse({ error: { code: authCheck.code, message: authCheck.message } }, authCheck.status);
  }

  let body: { url?: string };
  try {
    body = (await request.json()) as { url?: string };
  } catch {
    return jsonResponse({ error: { code: 'INVALID_JSON', message: 'Invalid JSON body.' } }, 400);
  }

  const configuredOrigin = new URL((env.VITE_SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '')).origin;
  let targetUrl: URL;
  try {
    targetUrl = new URL(String(body.url || ''));
  } catch {
    return jsonResponse({ error: { code: 'INVALID_URL', message: 'Invalid target URL.' } }, 400);
  }

  // Strict host allowlist prevents SSRF to arbitrary or private hosts.
  if (targetUrl.origin !== configuredOrigin || (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:')) {
    return jsonResponse(
      { error: { code: 'FORBIDDEN_HOST', message: `Diagnostics are restricted strictly to ${configuredOrigin}.` } },
      403
    );
  }

  const warnings: string[] = [];
  let httpStatus: number | null = null;
  let canonicalOk: boolean | null = null;
  let robotsOk: boolean | null = null;
  let structuredDataOk: boolean | null = null;
  let hasInitialHtmlContent: boolean | null = null;
  let inSitemap = false;

  try {
    const [pageRes, sitemapRes, robotsRes] = await Promise.all([
      fetch(targetUrl.toString(), { redirect: 'manual' }),
      fetch(`${configuredOrigin}/sitemap.xml`).catch(() => null),
      fetch(`${configuredOrigin}/robots.txt`).catch(() => null),
    ]);

    httpStatus = pageRes.status;
    if (httpStatus !== 200) {
      warnings.push(`Expected HTTP 200, received HTTP ${httpStatus}.`);
    }

    const html = await pageRes.text();
    const canonicalMatch = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i);
    canonicalOk = Boolean(canonicalMatch && canonicalMatch[1].replace(/\/+$/, '') === targetUrl.toString().replace(/\/+$/, ''));
    if (!canonicalOk) {
      warnings.push(
        canonicalMatch
          ? `Canonical tag points to "${canonicalMatch[1]}" instead of "${targetUrl.toString()}".`
          : 'Missing <link rel="canonical"> tag.'
      );
    }

    const robotsMeta = html.match(/<meta[^>]+name=["']robots["'][^>]+content=["']([^"']+)["']/i);
    robotsOk = !robotsMeta || !/noindex/i.test(robotsMeta[1]);
    if (!robotsOk) {
      warnings.push(`Page meta robots contains noindex ("${robotsMeta?.[1]}").`);
    }

    structuredDataOk = /<script[^>]+type=["']application\/ld\+json["']/i.test(html);
    if (!structuredDataOk) {
      warnings.push('No JSON-LD structured data detected in initial HTML.');
    }

    hasInitialHtmlContent = /<article\b/i.test(html) || html.replace(/<[^>]+>/g, ' ').trim().length > 800;
    if (!hasInitialHtmlContent) {
      warnings.push('Initial HTML appears thin or lacks prerendered <article> content.');
    }

    if (sitemapRes && sitemapRes.ok) {
      const sitemapXml = await sitemapRes.text();
      inSitemap = sitemapXml.includes(`<loc>${targetUrl.toString()}</loc>`);
      if (!inSitemap) {
        warnings.push('URL is not currently listed in /sitemap.xml.');
      }
    } else {
      warnings.push('Unable to fetch /sitemap.xml for inclusion verification.');
    }

    if (robotsRes && robotsRes.ok) {
      const robotsTxt = await robotsRes.text();
      if (/^Disallow:\s*\/blog\/?$/mi.test(robotsTxt)) {
        warnings.push('/robots.txt appears to disallow /blog/.');
        robotsOk = false;
      }
    }
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : 'Network error running diagnostics.');
  }

  return jsonResponse({
    ok: true,
    url: targetUrl.toString(),
    httpStatus,
    inSitemap,
    canonicalOk,
    robotsOk,
    structuredDataOk,
    hasInitialHtmlContent,
    warnings,
    checkedAt: new Date().toISOString(),
  });
}
