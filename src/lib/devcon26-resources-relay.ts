import {
  DEFAULT_EMS_API_ORIGIN,
  EMS_PUBLIC_RESOURCES_PATH,
  RESOURCES_RELAY_PATH,
  parsePublicResourcesPayload,
} from './devcon26-resources';

const JSON_CACHE_CONTROL = 'public, max-age=30, s-maxage=60, stale-while-revalidate=300';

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

export async function serveDevcon26Resources(
  request: Request,
  context?: ExecutionContext,
): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(new URL(RESOURCES_RELAY_PATH, request.url).toString(), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstream = await fetch(new URL(EMS_PUBLIC_RESOURCES_PATH, DEFAULT_EMS_API_ORIGIN), {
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

    const parsed = parsePublicResourcesPayload(await upstream.json());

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
