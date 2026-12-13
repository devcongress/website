import {
  DEFAULT_EMS_API_ORIGIN,
  EMS_PUBLIC_SPEAKERS_PATH,
  isValidSpeakerId,
  parsePublicSpeakersPayload,
} from './devcon26-speakers';

const JSON_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600, must-revalidate';
const PHOTO_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';
const UNVERSIONED_PHOTO_CACHE_CONTROL = 'public, max-age=300, s-maxage=3600, stale-while-revalidate=3600';
const EMS_PUBLIC_PROGRAMME_SPEAKERS_PATH = '/api/public/annual-conference/2026/programme/speakers';
const PHOTO_VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_RASTER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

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

export async function serveDevcon26Speakers(request: Request, context?: ExecutionContext): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(new URL('/devcon26/api/speakers', request.url).toString(), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstream = await fetch(new URL(EMS_PUBLIC_SPEAKERS_PATH, DEFAULT_EMS_API_ORIGIN), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });

    if (!upstream.ok) {
      return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }

    const parsed = parsePublicSpeakersPayload(await upstream.json(), true);

    if (!parsed) {
      return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }

    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': JSON_CACHE_CONTROL,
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
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

async function serveSpeakerPhotoRelay(
  request: Request,
  id: string,
  localRelayBasePath: string,
  upstreamBasePath: string,
  context?: ExecutionContext,
): Promise<Response> {
  if (!isValidSpeakerId(id)) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  const cache = edgeCache();
  const url = new URL(request.url);
  const rawVersion = url.searchParams.get('v')?.trim() ?? '';
  const version = PHOTO_VERSION_PATTERN.test(rawVersion) ? rawVersion : '';
  const cacheUrl = new URL(`${localRelayBasePath}/${encodeURIComponent(id)}/photo`, url.origin);

  if (version) cacheUrl.searchParams.set('v', version);
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });

  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return forMethod(hit, request.method);
  }

  try {
    const upstreamUrl = new URL(
      `${upstreamBasePath}/${encodeURIComponent(id)}/photo`,
      DEFAULT_EMS_API_ORIGIN,
    );

    if (version) upstreamUrl.searchParams.set('v', version);
    const upstream = await fetch(upstreamUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });

    if (upstream.status === 404) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    if (!upstream.ok) {
      return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }

    const contentType = upstream.headers.get('content-type') ?? '';
    const mime = contentType.split(';')[0]!.trim().toLowerCase();

    if (!ALLOWED_RASTER_MIMES.has(mime)) {
      return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }

    const bytes = await readBoundedBytes(upstream, MAX_PHOTO_BYTES);

    if (!bytes) {
      return new Response(null, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }

    const upstreamCacheControl = upstream.headers.get('cache-control') ?? '';
    const isShortUpstreamTtl = upstreamCacheControl.includes('s-maxage=3600')
      || upstreamCacheControl.includes('max-age=300');
    const cacheControl = version && !isShortUpstreamTtl
      ? PHOTO_CACHE_CONTROL
      : UNVERSIONED_PHOTO_CACHE_CONTROL;

    const response = new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Cache-Control': cacheControl,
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
    return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function serveDevcon26SpeakerPhoto(
  request: Request,
  sessionId: string,
  context?: ExecutionContext,
): Promise<Response> {
  return serveSpeakerPhotoRelay(
    request,
    sessionId,
    '/devcon26/api/speakers',
    EMS_PUBLIC_SPEAKERS_PATH,
    context,
  );
}

export async function serveDevcon26ProgrammeSpeakerPhoto(
  request: Request,
  speakerId: string,
  context?: ExecutionContext,
): Promise<Response> {
  return serveSpeakerPhotoRelay(
    request,
    speakerId,
    '/devcon26/api/programme/speakers',
    EMS_PUBLIC_PROGRAMME_SPEAKERS_PATH,
    context,
  );
}
