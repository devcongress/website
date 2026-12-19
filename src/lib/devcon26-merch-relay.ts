import {
  DEFAULT_EMS_API_ORIGIN,
  MERCH_PATH,
  isValidMerchItemId,
  parseMerchPayload,
} from './devcon26-merch';

const IMAGE_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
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

export async function serveDevcon26Merch(request: Request): Promise<Response> {
  try {
    const upstream = await fetch(new URL(MERCH_PATH, DEFAULT_EMS_API_ORIGIN), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (!upstream.ok) {
      return forMethod(
        new Response(null, {
          status: 503,
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
        request.method,
      );
    }

    const parsed = parseMerchPayload(await upstream.json(), true);

    if (!parsed) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
        request.method,
      );
    }

    return forMethod(
      Response.json(
        {
          year: 2026,
          visible: parsed.visible,
          updatedAt: parsed.updatedAt,
          items: parsed.items,
        },
        {
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        },
      ),
      request.method,
    );
  } catch {
    return forMethod(
      new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }),
      request.method,
    );
  }
}

export async function serveDevcon26MerchImage(
  request: Request,
  itemId: string,
  context?: ExecutionContext,
): Promise<Response> {
  if (!isValidMerchItemId(itemId)) {
    return forMethod(
      new Response(null, {
        status: 404,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }),
      request.method,
    );
  }

  const requestUrl = new URL(request.url);
  const rawVersion = requestUrl.searchParams.get('v')?.trim() ?? '';
  const version = VERSION_PATTERN.test(rawVersion) ? rawVersion : '';
  const cache = edgeCache();
  const cacheKeyUrl = new URL(`/devcon26/api/merch/${encodeURIComponent(itemId)}/image`, request.url);

  if (version) cacheKeyUrl.searchParams.set('v', version);
  const cacheKey = new Request(cacheKeyUrl.toString(), { method: 'GET' });

  if (cache && version) {
    const hit = await cache.match(cacheKey);

    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstreamUrl = new URL(`${MERCH_PATH}/${encodeURIComponent(itemId)}/image`, DEFAULT_EMS_API_ORIGIN);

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

    const contentType = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();

    if (!ALLOWED_IMAGE_TYPES.includes(contentType)) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const bytes = new Uint8Array(await upstream.arrayBuffer());

    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
      return forMethod(
        new Response(null, {
          status: 502,
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        }),
        request.method,
      );
    }

    const response = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': version ? IMAGE_CACHE_CONTROL : 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });

    if (cache && version) {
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
