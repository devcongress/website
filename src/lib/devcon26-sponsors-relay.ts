import {
  DEFAULT_EMS_API_ORIGIN,
  EMS_PUBLIC_SPONSORS_PATH,
  isValidSponsorId,
  parsePublicSponsorsPayload,
} from './devcon26-sponsors';

const JSON_CACHE_CONTROL = 'public, max-age=30, s-maxage=60, stale-while-revalidate=300';
const LOGO_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';
const ALLOWED_LOGO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;

function edgeCache(): Cache | null {
  try {
    return typeof caches !== 'undefined' && 'default' in caches
      ? (caches as unknown as { default: Cache }).default
      : null;
  } catch {
    return null;
  }
}

function forMethod(response: Response, method: string): Response {
  if (method !== 'HEAD') return response;

  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export async function serveDevcon26Sponsors(
  request: Request,
  context?: ExecutionContext,
): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(new URL('/devcon26/api/sponsors', request.url).toString(), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstream = await fetch(new URL(EMS_PUBLIC_SPONSORS_PATH, DEFAULT_EMS_API_ORIGIN), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (!upstream.ok) {
      return forMethod(
        new Response(null, {
          status: 503,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const parsed = parsePublicSponsorsPayload(await upstream.json(), true);

    if (!parsed) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': JSON_CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
    });
    const etag = upstream.headers.get('etag');

    if (etag) headers.set('ETag', etag);

    const response = new Response(JSON.stringify(parsed), { status: 200, headers });

    if (cache) {
      const write = cache.put(cacheKey, response.clone());
      if (context) context.waitUntil(write);
      else await write;
    }

    return forMethod(response, request.method);
  } catch {
    return forMethod(
      new Response(null, {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }),
      request.method,
    );
  }
}

export async function serveDevcon26SponsorLogo(
  request: Request,
  sponsorId: string,
  context?: ExecutionContext,
): Promise<Response> {
  if (!isValidSponsorId(sponsorId)) {
    return forMethod(
      new Response(null, {
        status: 404,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }),
      request.method,
    );
  }

  const cache = edgeCache();
  const url = new URL(request.url);
  const rawVersion = url.searchParams.get('v')?.trim() ?? '';
  const version = VERSION_PATTERN.test(rawVersion) ? rawVersion : '';
  const cacheUrl = new URL(`/devcon26/api/sponsors/${encodeURIComponent(sponsorId)}/logo`, url.origin);

  if (version) cacheUrl.searchParams.set('v', version);
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstreamUrl = new URL(
      `${EMS_PUBLIC_SPONSORS_PATH}/${encodeURIComponent(sponsorId)}/logo`,
      DEFAULT_EMS_API_ORIGIN,
    );

    if (version) upstreamUrl.searchParams.set('v', version);
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });

    if (upstream.status === 404) {
      return forMethod(
        new Response(null, {
          status: 404,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }
    if (!upstream.ok) {
      return forMethod(
        new Response(null, {
          status: 503,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const contentType = upstream.headers.get('content-type') ?? '';
    const normalizedType = contentType.split(';')[0]!.trim().toLowerCase();

    if (!ALLOWED_LOGO_TYPES.includes(normalizedType)) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const buffer = await upstream.arrayBuffer();

    if (buffer.byteLength === 0 || buffer.byteLength > MAX_LOGO_BYTES) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const response = new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': normalizedType,
        'Cache-Control': LOGO_CACHE_CONTROL,
        'X-Content-Type-Options': 'nosniff',
      },
    });

    if (cache) {
      const write = cache.put(cacheKey, response.clone());
      if (context) context.waitUntil(write);
      else await write;
    }

    return forMethod(response, request.method);
  } catch {
    return forMethod(
      new Response(null, {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }),
      request.method,
    );
  }
}
