/// <reference types="@cloudflare/workers-types" />

import { DEVCON_EDITIONS_RELAY_PATH } from './lib/devcon-editions';
import {
  serveDevconEditionMerch,
  serveDevconEditionMerchImage,
  serveDevconEditionResources,
  serveDevconEditionSpeakerPhoto,
  serveDevconEditionSpeakers,
  serveDevconEditionSpeakerSlide,
  serveDevconEditions,
} from './lib/devcon-editions-relay';
import { ATTENDANCE_RELAY_PATH } from './lib/devcon26-attendance-counter';
import { serveAttendanceCounter } from './lib/devcon26-attendance-relay';
import {
  MERCH_CHECKOUT_INIT_RELAY_PATH,
  MERCH_CHECKOUT_VERIFY_RELAY_PATH,
  MERCH_RELAY_PATH,
} from './lib/devcon26-merch';
import {
  serveDevcon26Merch,
  serveDevcon26MerchCheckoutInitialize,
  serveDevcon26MerchCheckoutVerify,
  serveDevcon26MerchImage,
} from './lib/devcon26-merch-relay';
import { SPEAKERS_RELAY_PATH } from './lib/devcon26-speakers';
import {
  serveDevcon26ProgrammeSpeakerPhoto,
  serveDevcon26SpeakerPhoto,
  serveDevcon26Speakers,
} from './lib/devcon26-speakers-relay';
import { SPONSORS_RELAY_PATH } from './lib/devcon26-sponsors';
import { serveDevcon26SponsorLogo, serveDevcon26Sponsors } from './lib/devcon26-sponsors-relay';
import { RESOURCES_RELAY_PATH } from './lib/devcon26-resources';
import { serveDevcon26Resources } from './lib/devcon26-resources-relay';
import { renderPublicBadgePage, renderPublicBadgeSvg } from './lib/devcon26-public-badge';
import { PHYSICAL_BADGE_PATH } from './lib/devcon26-digital-badge';
import { createEventsCalendar, createSingleEventCalendar } from './lib/event-calendar';
import {
  fetchLiveDevcon26SocialCard,
  fetchLiveDevcon26SocialCardImage,
  isDevcon26SocialCardSlug,
} from './lib/live-devcon26-social-cards';
import { fetchLivePublicEvent, fetchLivePublicEvents } from './lib/live-public-events';

interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const EVENT_ROUTE = /^\/events\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,239})\/?$/;
const DEVCON_EDITION_ROUTE = /^\/devcon\/(\d{4})\/?$/;
const DEVCON26_MERCH_CHECKOUT_PATHS = new Set(['/devcon/2026/merch/checkout', '/devcon/2026/merch/checkout/']);
const DEVCON26_MERCH_CONFIRMATION_PATHS = new Set(['/devcon/2026/merch/confirmation', '/devcon/2026/merch/confirmation/']);
const DEVCON_EDITION_SPEAKERS_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/speakers\/?$/;
const DEVCON_EDITION_SPEAKER_PHOTO_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/speakers\/([0-9a-fA-F-]{36})\/photo\/?$/;
const DEVCON_EDITION_SPEAKER_SLIDE_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/speakers\/([0-9a-fA-F-]{36})\/slides\/([0-9a-fA-F-]{36})\/?$/;
const DEVCON_EDITION_RESOURCES_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/resources\/?$/;
const DEVCON_EDITION_MERCH_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/merch\/?$/;
const DEVCON_EDITION_MERCH_IMAGE_RELAY_ROUTE = /^\/devcon\/api\/(\d{4})\/merch\/([a-z0-9][a-z0-9_-]{0,63})\/image\/?$/;
const DEVCON_EDITION_SHELL_PATH = '/devcon/edition/';
const DEVCON26_ROOT_PATHS = new Set(['/devcon26', '/devcon26/']);
const SPEAKER_PHOTO_RELAY_ROUTE = /^\/devcon26\/api\/speakers\/([0-9a-fA-F-]{36})\/photo\/?$/;
const PROGRAMME_SPEAKER_PHOTO_RELAY_ROUTE = /^\/devcon26\/api\/programme\/speakers\/([^/]{1,128})\/photo\/?$/;
const SPONSOR_LOGO_RELAY_ROUTE = /^\/devcon26\/api\/sponsors\/([a-z0-9][a-z0-9_-]{0,63})\/logo\/?$/;
const MERCH_IMAGE_RELAY_ROUTE = /^\/devcon26\/api\/merch\/([a-z0-9][a-z0-9_-]{0,63})\/image\/?$/;
const SOCIAL_CARD_ROUTE = /^\/devcon26\/cards\/([A-Za-z0-9_-]{22,80})\/?$/;
const SOCIAL_CARD_IMAGE_ROUTE = /^\/devcon26\/cards\/([A-Za-z0-9_-]{22,80})\/image\/?$/;
const SOCIAL_CARD_PREVIEW_ROUTE = /^\/devcon26\/cards\/([A-Za-z0-9_-]{22,80})\/preview\.svg\/?$/;
const CALENDAR_PATH = '/events/calendar.ics';
const PROGRAMME_RELAY_PATH = '/__public/devcon26/programme';
const PROGRAMME_UPSTREAM = 'https://em.devcongress.org/api/public/annual-conference/2026/programme';
const WEBSITE_PREVIEW_HOST = /^[a-z0-9-]+-devcongress-website\.admins-a7d\.workers\.dev$/;
const PROGRAMME_MAX_BYTES = 1024 * 1024;
const EVENT_SHELL_PATH = '/events/';
const SUPPORT_PATHS = new Set(['/support', '/support/']);
const SUPPORT_URL = 'https://pages.inttegro.com/buy/sale_eLiPUNAEjfeHZOX4VHQPuy0oJWQT6n0g7Bdof5rr';
const EVENT_READINESS_PARAM = 'readiness';
const CALENDAR_CACHE_SECONDS = 60;
const READINESS_CACHE_SECONDS = 30;
const MISSING_EVENT_CACHE_SECONDS = 15;
const READINESS_CACHE_MARKER = '1';

export default {
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === DEVCON_EDITIONS_RELAY_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditions(request);
    }

    const devconSpeakersMatch = url.pathname.match(DEVCON_EDITION_SPEAKERS_RELAY_ROUTE);
    if (devconSpeakersMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionSpeakers(request, devconSpeakersMatch[1]);
    }

    const devconSpeakerPhotoMatch = url.pathname.match(DEVCON_EDITION_SPEAKER_PHOTO_RELAY_ROUTE);
    if (devconSpeakerPhotoMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionSpeakerPhoto(request, devconSpeakerPhotoMatch[1], devconSpeakerPhotoMatch[2]);
    }

    const devconSpeakerSlideMatch = url.pathname.match(DEVCON_EDITION_SPEAKER_SLIDE_RELAY_ROUTE);
    if (devconSpeakerSlideMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionSpeakerSlide(
        request,
        devconSpeakerSlideMatch[1],
        devconSpeakerSlideMatch[2],
        devconSpeakerSlideMatch[3],
      );
    }

    const devconResourcesMatch = url.pathname.match(DEVCON_EDITION_RESOURCES_RELAY_ROUTE);
    if (devconResourcesMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionResources(request, devconResourcesMatch[1]);
    }

    const devconMerchMatch = url.pathname.match(DEVCON_EDITION_MERCH_RELAY_ROUTE);
    if (devconMerchMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionMerch(request, devconMerchMatch[1]);
    }

    const devconMerchImageMatch = url.pathname.match(DEVCON_EDITION_MERCH_IMAGE_RELAY_ROUTE);
    if (devconMerchImageMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevconEditionMerchImage(request, devconMerchImageMatch[1], devconMerchImageMatch[2]);
    }

    if (DEVCON26_ROOT_PATHS.has(url.pathname)) {
      return Response.redirect(new URL('/devcon/2026', url), 302);
    }

    if (DEVCON26_MERCH_CHECKOUT_PATHS.has(url.pathname)) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      const shellUrl = new URL('/devcon26/merch/checkout/', url);
      shellUrl.search = url.search;
      return env.ASSETS.fetch(new Request(shellUrl.toString(), request));
    }

    if (DEVCON26_MERCH_CONFIRMATION_PATHS.has(url.pathname)) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      const shellUrl = new URL('/devcon26/merch/confirmation/', url);
      shellUrl.search = url.search;
      return env.ASSETS.fetch(new Request(shellUrl.toString(), request));
    }

    if (DEVCON_EDITION_ROUTE.test(url.pathname)) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      const shellUrl = new URL(DEVCON_EDITION_SHELL_PATH, url);
      return env.ASSETS.fetch(new Request(shellUrl.toString(), request));
    }

    if (url.pathname === PROGRAMME_RELAY_PATH) {
      if (!WEBSITE_PREVIEW_HOST.test(url.hostname)) return notFound();
      if (request.method !== 'GET') {
        return new Response('Method not allowed', {
          status: 405,
          headers: { Allow: 'GET', 'Cache-Control': 'no-store' },
        });
      }
      return servePreviewProgramme();
    }

    if (url.pathname === ATTENDANCE_RELAY_PATH) {
      if (request.method !== 'GET') return methodNotAllowed();
      return serveAttendanceCounter();
    }

    if (url.pathname === MERCH_RELAY_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26Merch(request);
    }

    if (url.pathname === MERCH_CHECKOUT_INIT_RELAY_PATH) {
      if (request.method !== 'POST') return postMethodNotAllowed();
      return serveDevcon26MerchCheckoutInitialize(request);
    }

    if (url.pathname === MERCH_CHECKOUT_VERIFY_RELAY_PATH) {
      if (request.method !== 'POST') return postMethodNotAllowed();
      return serveDevcon26MerchCheckoutVerify(request);
    }

    const merchImageMatch = url.pathname.match(MERCH_IMAGE_RELAY_ROUTE);
    if (merchImageMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26MerchImage(request, merchImageMatch[1], context);
    }

    if (url.pathname === SPEAKERS_RELAY_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26Speakers(request, context);
    }

    const speakerPhotoMatch = url.pathname.match(SPEAKER_PHOTO_RELAY_ROUTE);
    if (speakerPhotoMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26SpeakerPhoto(request, speakerPhotoMatch[1], context);
    }

    const programmeSpeakerPhotoMatch = url.pathname.match(PROGRAMME_SPEAKER_PHOTO_RELAY_ROUTE);
    if (programmeSpeakerPhotoMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26ProgrammeSpeakerPhoto(request, programmeSpeakerPhotoMatch[1], context);
    }

    if (url.pathname === SPONSORS_RELAY_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26Sponsors(request, context);
    }

    if (url.pathname === RESOURCES_RELAY_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26Resources(request, context);
    }

    const sponsorLogoMatch = url.pathname.match(SPONSOR_LOGO_RELAY_ROUTE);
    if (sponsorLogoMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveDevcon26SponsorLogo(request, sponsorLogoMatch[1], context);
    }

    if (SUPPORT_PATHS.has(url.pathname)) {
      return Response.redirect(SUPPORT_URL, 307);
    }

    if (url.pathname === CALENDAR_PATH) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveLiveCalendar(request, context);
    }

    const eventCalendarMatch = url.pathname.match(/^\/events\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,239})\/calendar\.ics$/);
    if (eventCalendarMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveSingleEventCalendar(request, eventCalendarMatch[1], context);
    }

    const socialCardImageMatch = url.pathname.match(SOCIAL_CARD_IMAGE_ROUTE);

    if (socialCardImageMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveLiveSocialCardImage(request, socialCardImageMatch[1]);
    }

    const socialCardPreviewMatch = url.pathname.match(SOCIAL_CARD_PREVIEW_ROUTE);

    if (socialCardPreviewMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveLiveSocialCardPreview(request, env, socialCardPreviewMatch[1]);
    }

    const socialCardMatch = url.pathname.match(SOCIAL_CARD_ROUTE);

    if (socialCardMatch) {
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveLiveSocialCardPage(request, socialCardMatch[1]);
    }

    const eventMatch = url.pathname.match(EVENT_ROUTE);
    if (eventMatch && eventMatch[1] !== 'index' && eventMatch[1] !== 'submit') {
      if (url.searchParams.get(EVENT_READINESS_PARAM) === '1') {
        if (!isReadableMethod(request.method)) return methodNotAllowed();
        return serveLiveEventReadiness(request, eventMatch[1], context);
      }
      if (!isReadableMethod(request.method)) return methodNotAllowed();
      return serveLiveEventShell(request, env, eventMatch[1]);
    }

    return env.ASSETS.fetch(request);
  },
};

async function servePreviewProgramme(): Promise<Response> {
  try {
    const upstream = await fetch(PROGRAMME_UPSTREAM, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
    });

    const contentType = upstream.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();

    if (!upstream.ok || !upstream.body || contentType !== 'application/json') {
      return serviceUnavailable('Programme temporarily unavailable');
    }

    const reader = upstream.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;
        total += value.byteLength;
        if (total > PROGRAMME_MAX_BYTES) {
          await reader.cancel();
          return serviceUnavailable('Programme temporarily unavailable');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const body = new Uint8Array(total);
    let offset = 0;

    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new Response(body, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return serviceUnavailable('Programme temporarily unavailable');
  }
}

async function serveLiveSocialCardPage(request: Request, slug: string): Promise<Response> {
  if (!isDevcon26SocialCardSlug(slug)) return notFound();

  try {
    const card = await fetchLiveDevcon26SocialCard(slug);

    if (!card) return notFound();
    const url = new URL(request.url);
    const pageUrl = `${url.origin}/devcon26/cards/${encodeURIComponent(slug)}`;
    const body = renderPublicBadgePage(card, pageUrl);

    return responseForMethod(new Response(body, {
      headers: {
        ...cacheHeaders(300),
        'Content-Type': 'text/html; charset=utf-8',
      },
    }), request.method);
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_social_card_lookup_failed', slug, error_name: error instanceof Error ? error.name : 'Error' }));
    return serviceUnavailable('Social card temporarily unavailable');
  }
}

async function serveLiveSocialCardPreview(request: Request, env: Env, slug: string): Promise<Response> {
  if (!isDevcon26SocialCardSlug(slug)) return notFound();

  try {
    const card = await fetchLiveDevcon26SocialCard(slug);

    if (!card) return notFound();
    const logoResponse = await env.ASSETS.fetch(new Request(new URL('/images/logo.png', request.url)));
    const logo = await publicImageDataUrl(logoResponse, 512 * 1024);
    const backingResponse = await env.ASSETS.fetch(new Request(new URL(PHYSICAL_BADGE_PATH, request.url)));
    const backing = await publicImageDataUrl(backingResponse, 5 * 1024 * 1024);
    let photo = '';

    if (card.photo_available) {
      const response = await fetchLiveDevcon26SocialCardImage(slug);

      if (!response) return notFound();
      photo = await publicImageDataUrl(response, 5 * 1024 * 1024);
    }
    const svg = renderPublicBadgeSvg(card, photo, logo, backing);

    return responseForMethod(new Response(svg, {
      headers: {
        ...cacheHeaders(300),
        'Content-Type': 'image/svg+xml; charset=utf-8',
      },
    }), request.method);
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_social_card_preview_lookup_failed', slug, error_name: error instanceof Error ? error.name : 'Error' }));
    return serviceUnavailable('Social card preview temporarily unavailable');
  }
}

async function serveLiveSocialCardImage(request: Request, slug: string): Promise<Response> {
  if (!isDevcon26SocialCardSlug(slug)) return notFound();

  try {
    const image = await fetchLiveDevcon26SocialCardImage(slug);

    if (!image) return notFound();
    const contentType = image.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();

    if (!contentType || !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(contentType)) {
      return serviceUnavailable('Social card image temporarily unavailable');
    }
    return responseForMethod(new Response(image.body, {
      headers: {
        ...cacheHeaders(300),
        'Content-Type': contentType,
      },
    }), request.method);
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_social_card_image_lookup_failed', slug, error_name: error instanceof Error ? error.name : 'Error' }));
    return serviceUnavailable('Social card image temporarily unavailable');
  }
}

async function publicImageDataUrl(response: Response, maxBytes: number): Promise<string> {
  const type = response.headers.get('Content-Type')?.split(';')[0];

  if (!response.ok || !type || !['image/png', 'image/jpeg', 'image/webp', 'image/avif'].includes(type) || !response.body) {
    throw new Error('Public badge image unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('Public badge image too large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  let binary = '';

  for (const chunk of chunks) {
    for (let offset = 0; offset < chunk.length; offset += 8192) {
      binary += String.fromCharCode(...chunk.subarray(offset, offset + 8192));
    }
  }

  return `data:${type};base64,${btoa(binary)}`;
}

async function serveLiveEventShell(request: Request, env: Env, slug: string): Promise<Response> {
  try {
    const shellUrl = new URL(EVENT_SHELL_PATH, request.url);
    const shellResponse = await env.ASSETS.fetch(new Request(shellUrl, request));
    if (!shellResponse.ok) return shellResponse;

    const headers = new Headers(shellResponse.headers);
    headers.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(shellResponse.body, {
      status: shellResponse.status,
      headers,
    });
  } catch (error) {
    console.error(JSON.stringify({
      event: 'public_event_route_lookup_failed',
      slug,
      error_name: error instanceof Error ? error.name : 'Error',
    }));
    return serviceUnavailable('Public event temporarily unavailable');
  }
}

async function serveLiveEventReadiness(
  request: Request,
  slug: string,
  context: ExecutionContext,
): Promise<Response> {
  const cacheKey = createCacheKey(request, `?${EVENT_READINESS_PARAM}=1`);
  const cachedResponse = await readCache(cacheKey);
  if (cachedResponse) return readinessResponseFromCache(cachedResponse, request.method);

  try {
    const event = await fetchLivePublicEvent(slug);
    if (!event) {
      const response = new Response('Event not found', {
        status: 404,
        headers: cacheHeaders(MISSING_EVENT_CACHE_SECONDS),
      });
      cacheResponse(context, cacheKey, response);
      return responseForMethod(response, request.method);
    }

    const responseHeaders = cacheHeaders(READINESS_CACHE_SECONDS);
    const response = new Response(null, {
      status: 204,
      headers: responseHeaders,
    });
    cacheResponse(context, cacheKey, new Response('ready', {
      headers: {
        ...responseHeaders,
        'X-Event-Ready': READINESS_CACHE_MARKER,
      },
    }));
    return responseForMethod(response, request.method);
  } catch (error) {
    console.error(JSON.stringify({
      event: 'public_event_readiness_lookup_failed',
      slug,
      error_name: error instanceof Error ? error.name : 'Error',
    }));
    return serviceUnavailable('Public event temporarily unavailable');
  }
}

function readinessResponseFromCache(response: Response, method: string): Response {
  if (response.headers.get('X-Event-Ready') !== READINESS_CACHE_MARKER) {
    return responseForMethod(response, method);
  }

  const headers = new Headers(response.headers);
  headers.delete('Content-Length');
  headers.delete('Content-Type');
  headers.delete('X-Event-Ready');
  return new Response(null, {
    status: 204,
    headers,
  });
}

async function serveSingleEventCalendar(request: Request, slug: string, context: ExecutionContext): Promise<Response> {
  const cacheKey = createCacheKey(request);
  const cachedResponse = await readCache(cacheKey);
  if (cachedResponse) return responseForMethod(cachedResponse, request.method);

  try {
    const event = await fetchLivePublicEvent(slug);
    if (!event) return notFound();
    const response = new Response(createSingleEventCalendar(event), {
      headers: {
        ...cacheHeaders(CALENDAR_CACHE_SECONDS),
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="${slug}.ics"`,
      },
    });
    cacheResponse(context, cacheKey, response);
    return responseForMethod(response, request.method);
  } catch (error) {
    console.error(JSON.stringify({ event: 'public_event_calendar_lookup_failed', slug, error_name: error instanceof Error ? error.name : 'Error' }));
    return serviceUnavailable('Public event calendar temporarily unavailable');
  }
}

async function serveLiveCalendar(request: Request, context: ExecutionContext): Promise<Response> {
  const cacheKey = createCacheKey(request);
  const cachedResponse = await readCache(cacheKey);
  if (cachedResponse) return responseForMethod(cachedResponse, request.method);

  try {
    const events = await fetchLivePublicEvents();
    const body = createEventsCalendar(events);
    const response = new Response(body, {
      headers: {
        ...cacheHeaders(CALENDAR_CACHE_SECONDS),
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="devcongress-events.ics"',
      },
    });
    cacheResponse(context, cacheKey, response);
    return responseForMethod(response, request.method);
  } catch (error) {
    console.error(JSON.stringify({
      event: 'public_event_calendar_lookup_failed',
      error_name: error instanceof Error ? error.name : 'Error',
    }));
    return serviceUnavailable('Public event calendar temporarily unavailable');
  }
}

function createCacheKey(request: Request, search = ''): Request {
  const url = new URL(request.url);
  url.search = search;
  url.hash = '';
  return new Request(url, { method: 'GET' });
}

async function readCache(cacheKey: Request): Promise<Response | null> {
  try {
    const response = await caches.default.match(cacheKey);
    return response ? withCacheHitHeader(response) : null;
  } catch (error) {
    logCacheFailure('read', error);
    return null;
  }
}

function withCacheHitHeader(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Website-Cache', 'HIT');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function cacheResponse(context: ExecutionContext, cacheKey: Request, response: Response): void {
  context.waitUntil(
    caches.default.put(cacheKey, response.clone()).catch((error) => logCacheFailure('write', error)),
  );
}

function responseForMethod(response: Response, method: string): Response {
  if (method !== 'HEAD') return response;
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function cacheHeaders(maxAgeSeconds: number): Record<string, string> {
  return {
    'Cache-Control': `public, max-age=${maxAgeSeconds}, s-maxage=${maxAgeSeconds}, stale-while-revalidate=300`,
    'X-Content-Type-Options': 'nosniff',
  };
}

function isReadableMethod(method: string): boolean {
  return method === 'GET' || method === 'HEAD';
}

function methodNotAllowed(): Response {
  return new Response('Method not allowed', {
    status: 405,
    headers: {
      Allow: 'GET, HEAD',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function postMethodNotAllowed(): Response {
  return new Response('Method not allowed', {
    status: 405,
    headers: {
      Allow: 'POST',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function notFound(): Response {
  return new Response('Not found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function serviceUnavailable(message: string): Response {
  return new Response(message, {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function logCacheFailure(operation: 'read' | 'write', error: unknown): void {
  console.error(JSON.stringify({
    event: 'public_event_cache_failed',
    operation,
    error_name: error instanceof Error ? error.name : 'Error',
  }));
}
