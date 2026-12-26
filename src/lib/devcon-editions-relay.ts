import {
  DEFAULT_EMS_API_ORIGIN,
  EMS_PUBLIC_EDITIONS_PATH,
  isValidConferenceYear,
  isValidUuid,
  parseEditionSpeakersPayload,
  parsePublicEditionsPayload,
} from './devcon-editions';
import { isValidMerchItemId, parseMerchPayload } from './devcon26-merch';
import { parsePublicResourcesPayload } from './devcon26-resources';

const PHOTO_VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;
const ALLOWED_RASTER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const ALLOWED_SLIDE_MIMES = new Set([
  'application/pdf',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream',
]);

function forMethod(response: Response, method: string): Response {
  if (method !== 'HEAD') return response;

  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length'));

  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!response.body) {
    const fallback = new Uint8Array(await response.arrayBuffer());

    return fallback.byteLength <= maxBytes ? fallback : null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return combined;
}

export async function serveDevconEditions(request: Request): Promise<Response> {
  try {
    const upstream = await fetch(new URL(EMS_PUBLIC_EDITIONS_PATH, DEFAULT_EMS_API_ORIGIN), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const parsed = parsePublicEditionsPayload(await upstream.json());

    if (!parsed) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300',
      'X-Content-Type-Options': 'nosniff',
    });
    const etag = upstream.headers.get('etag');

    if (etag) headers.set('ETag', etag);

    return forMethod(new Response(JSON.stringify(parsed), { status: 200, headers }), request.method);
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionSpeakers(request: Request, yearParam: string): Promise<Response> {
  if (!isValidConferenceYear(yearParam)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
  const year = Number(yearParam);

  try {
    const upstream = await fetch(
      new URL(`/api/public/annual-conference/${year}/speakers`, DEFAULT_EMS_API_ORIGIN),
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      },
    );

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const parsed = parseEditionSpeakersPayload(await upstream.json(), year, true);

    if (!parsed) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    const etag = upstream.headers.get('etag');

    if (etag) headers.set('ETag', etag);

    return forMethod(new Response(JSON.stringify(parsed), { status: 200, headers }), request.method);
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionSpeakerPhoto(
  request: Request,
  yearParam: string,
  sessionId: string,
): Promise<Response> {
  if (!isValidConferenceYear(yearParam) || !isValidUuid(sessionId)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }

  const url = new URL(request.url);
  const rawVersion = url.searchParams.get('v')?.trim() ?? '';
  const version = PHOTO_VERSION_PATTERN.test(rawVersion) ? rawVersion : '';
  const upstreamUrl = new URL(
    `/api/public/annual-conference/${yearParam}/speakers/${encodeURIComponent(sessionId)}/photo`,
    DEFAULT_EMS_API_ORIGIN,
  );

  if (version) upstreamUrl.searchParams.set('v', version);

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const contentType = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';

    if (!ALLOWED_RASTER_MIMES.has(contentType)) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const bytes = await readBoundedBytes(upstream, MAX_MEDIA_BYTES);

    if (!bytes || !bytes.byteLength) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    return forMethod(
      new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': version
            ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
            : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      }),
      request.method,
    );
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionSpeakerSlide(
  request: Request,
  yearParam: string,
  sessionId: string,
  materialId: string,
): Promise<Response> {
  if (!isValidConferenceYear(yearParam) || !isValidUuid(sessionId) || !isValidUuid(materialId)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }

  try {
    const upstream = await fetch(
      new URL(
        `/api/public/annual-conference/${yearParam}/speakers/${encodeURIComponent(sessionId)}/slides/${encodeURIComponent(materialId)}`,
        DEFAULT_EMS_API_ORIGIN,
      ),
      {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(12_000),
      },
    );

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const contentType = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? 'application/octet-stream';

    if (!ALLOWED_SLIDE_MIMES.has(contentType)) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const bytes = await readBoundedBytes(upstream, MAX_MEDIA_BYTES);

    if (!bytes || !bytes.byteLength) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const headers = new Headers({
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    const disposition = upstream.headers.get('content-disposition');

    if (disposition) headers.set('Content-Disposition', disposition);

    return forMethod(new Response(bytes, { status: 200, headers }), request.method);
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionResources(request: Request, yearParam: string): Promise<Response> {
  if (!isValidConferenceYear(yearParam)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }

  try {
    const upstream = await fetch(
      new URL(`/api/public/annual-conference/${yearParam}/resources`, DEFAULT_EMS_API_ORIGIN),
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      },
    );

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const parsed = parsePublicResourcesPayload(await upstream.json());

    if (!parsed) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300',
      'X-Content-Type-Options': 'nosniff',
    });
    const etag = upstream.headers.get('etag');

    if (etag) headers.set('ETag', etag);

    return forMethod(new Response(JSON.stringify(parsed), { status: 200, headers }), request.method);
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionMerch(request: Request, yearParam: string): Promise<Response> {
  if (!isValidConferenceYear(yearParam)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }

  try {
    const upstream = await fetch(
      new URL(`/api/public/annual-conference/${yearParam}/merch`, DEFAULT_EMS_API_ORIGIN),
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      },
    );

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const parsed = parseMerchPayload(await upstream.json(), false);

    if (!parsed) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const rewritten = {
      ...parsed,
      items: parsed.items.map((item) => ({
        ...item,
        imageUrl: item.imageVersion
          ? `/devcon/api/${yearParam}/merch/${encodeURIComponent(item.id)}/image?v=${encodeURIComponent(item.imageVersion)}`
          : null,
      })),
    };

    return forMethod(
      new Response(JSON.stringify(rewritten), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }),
      request.method,
    );
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}

export async function serveDevconEditionMerchImage(
  request: Request,
  yearParam: string,
  itemId: string,
): Promise<Response> {
  if (!isValidConferenceYear(yearParam) || !isValidMerchItemId(itemId)) {
    return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }

  const url = new URL(request.url);
  const rawVersion = url.searchParams.get('v')?.trim() ?? '';
  const version = PHOTO_VERSION_PATTERN.test(rawVersion) ? rawVersion : '';
  const cache = typeof caches !== 'undefined' && 'default' in caches
    ? (caches as unknown as { default: Cache }).default
    : null;
  const cacheKey = cache && version ? new Request(url.toString(), { method: 'GET' }) : null;

  if (cache && cacheKey) {
    try {
      const hit = await cache.match(cacheKey);

      if (hit) return forMethod(hit, request.method);
    } catch {
      // Fall through to origin fetch on cache read errors.
    }
  }

  const upstreamUrl = new URL(
    `/api/public/annual-conference/${yearParam}/merch/${encodeURIComponent(itemId)}/image`,
    DEFAULT_EMS_API_ORIGIN,
  );

  if (version) upstreamUrl.searchParams.set('v', version);

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (upstream.status === 404) {
      return forMethod(new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }
    if (!upstream.ok) {
      return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const contentType = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';

    if (!ALLOWED_RASTER_MIMES.has(contentType)) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const bytes = await readBoundedBytes(upstream, MAX_MEDIA_BYTES);

    if (!bytes || !bytes.byteLength) {
      return forMethod(new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } }), request.method);
    }

    const response = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': version
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });

    if (cache && cacheKey) {
      try {
        await cache.put(cacheKey, response.clone());
      } catch {
        // Ignore edge cache write failures.
      }
    }

    return forMethod(response, request.method);
  } catch {
    return forMethod(new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } }), request.method);
  }
}
