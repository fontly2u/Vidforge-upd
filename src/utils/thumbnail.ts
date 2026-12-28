import { ThumbnailOption } from './youtube.ts';

export type ThumbnailStatus = 'checking' | 'available' | 'unavailable';

export interface VerifiedThumbnail extends ThumbnailOption {
  status: ThumbnailStatus;
  actualWidth: number | null;
  actualHeight: number | null;
  fileSizeBytes: number | null;
  isPlaceholder: boolean;
  reason: string | null;
}

interface TierSpec {
  minWidth: number;
  minHeight: number;
}

/**
 * Expected minimum real dimensions per YouTube thumbnail tier.
 * YouTube's missing-thumbnail gray placeholder is 120x90 (approx 1,097 bytes)
 * and may occasionally be returned with HTTP 200 by caches or proxies.
 */
const TIER_MIN_DIMENSIONS: Record<string, TierSpec> = {
  maxres: { minWidth: 1200, minHeight: 675 },
  sd: { minWidth: 600, minHeight: 400 },
  hq: { minWidth: 400, minHeight: 300 },
  mq: { minWidth: 280, minHeight: 160 },
};

const PLACEHOLDER_MAX_WIDTH = 120;
const PLACEHOLDER_MAX_HEIGHT = 90;
const PLACEHOLDER_BYTE_CEILING = 1500;
const VERIFY_TIMEOUT_MS = 8000;

/**
 * Reads JPEG pixel dimensions directly from SOF0/SOF1/SOF2 frame headers.
 * Works identically in browsers and Node without relying on DOM/Canvas.
 */
export function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    // Skip padding bytes (0xFF) and standalone markers without length fields
    if (marker === 0xff || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    const segmentLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLen < 2 || offset + 2 + segmentLen > bytes.length) {
      return null;
    }
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      if (width > 0 && height > 0) {
        return { width, height };
      }
      return null;
    }
    offset += 2 + segmentLen;
  }
  return null;
}

export function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(2)} MB`;
}

export function isYouTubePlaceholder(
  width: number,
  height: number,
  fileSizeBytes: number
): boolean {
  if (width <= PLACEHOLDER_MAX_WIDTH && height <= PLACEHOLDER_MAX_HEIGHT) {
    return true;
  }
  if (fileSizeBytes > 0 && fileSizeBytes <= PLACEHOLDER_BYTE_CEILING && width <= 160) {
    return true;
  }
  return false;
}

function unavailableResult(
  option: ThumbnailOption,
  reason: string,
  extra?: Partial<Pick<VerifiedThumbnail, 'actualWidth' | 'actualHeight' | 'fileSizeBytes' | 'isPlaceholder'>>
): VerifiedThumbnail {
  return {
    ...option,
    status: 'unavailable',
    actualWidth: extra?.actualWidth ?? null,
    actualHeight: extra?.actualHeight ?? null,
    fileSizeBytes: extra?.fileSizeBytes ?? null,
    isPlaceholder: extra?.isPlaceholder ?? false,
    reason,
  };
}

/**
 * Verifies a single YouTube thumbnail URL by fetching its actual bytes,
 * checking HTTP status + Content-Type, decoding real image dimensions,
 * and detecting low-resolution 120x90 placeholder responses.
 */
export async function verifyThumbnailOption(
  option: ThumbnailOption,
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedThumbnail> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);

  try {
    const response = await fetchImpl(option.url, {
      method: 'GET',
      signal: controller.signal,
    });

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const arrayBuffer = await response.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const fileSizeBytes = bytes.byteLength;

    if (!response.ok) {
      const dims = parseJpegDimensions(bytes);
      const placeholder = dims ? isYouTubePlaceholder(dims.width, dims.height, fileSizeBytes) : false;
      return unavailableResult(
        option,
        placeholder
          ? 'Not uploaded for this video (YouTube returned a placeholder).'
          : `Not available (HTTP ${response.status}).`,
        {
          actualWidth: dims?.width ?? null,
          actualHeight: dims?.height ?? null,
          fileSizeBytes,
          isPlaceholder: placeholder,
        }
      );
    }

    if (contentType && !contentType.startsWith('image/')) {
      return unavailableResult(option, 'Response was not a valid image file.');
    }

    if (fileSizeBytes === 0) {
      return unavailableResult(option, 'Received an empty image response.');
    }

    let dims = parseJpegDimensions(bytes);

    // Fallback to browser Image decoding if JPEG SOF header wasn't found (e.g., WebP/PNG)
    if (!dims && typeof createImageBitmap === 'function' && typeof Blob !== 'undefined') {
      try {
        const bitmap = await createImageBitmap(new Blob([bytes], { type: contentType || 'image/jpeg' }));
        dims = { width: bitmap.width, height: bitmap.height };
        bitmap.close();
      } catch {
        dims = null;
      }
    }

    if (!dims || dims.width === 0 || dims.height === 0) {
      return unavailableResult(option, 'Could not read valid image dimensions.');
    }

    if (isYouTubePlaceholder(dims.width, dims.height, fileSizeBytes)) {
      return unavailableResult(
        option,
        `Placeholder image detected (${dims.width}×${dims.height} px) instead of this resolution.`,
        {
          actualWidth: dims.width,
          actualHeight: dims.height,
          fileSizeBytes,
          isPlaceholder: true,
        }
      );
    }

    const spec = TIER_MIN_DIMENSIONS[option.key];
    if (spec && (dims.width < spec.minWidth || dims.height < spec.minHeight)) {
      return unavailableResult(
        option,
        `Returned lower resolution (${dims.width}×${dims.height} px) than expected for this tier.`,
        {
          actualWidth: dims.width,
          actualHeight: dims.height,
          fileSizeBytes,
          isPlaceholder: true,
        }
      );
    }

    return {
      ...option,
      status: 'available',
      actualWidth: dims.width,
      actualHeight: dims.height,
      fileSizeBytes,
      isPlaceholder: false,
      reason: null,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return unavailableResult(
      option,
      isAbort ? 'Timed out while verifying thumbnail.' : 'Network error while verifying thumbnail.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyAllThumbnails(
  options: ThumbnailOption[],
  fetchImpl: typeof fetch = fetch
): Promise<VerifiedThumbnail[]> {
  return Promise.all(options.map((opt) => verifyThumbnailOption(opt, fetchImpl)));
}
