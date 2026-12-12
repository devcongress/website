const sponsorsRelayPath = '/devcon26/api/sponsors';
const sponsorLogoPattern = /^\/devcon26\/api\/sponsors\/([a-z0-9][a-z0-9_-]{0,63})\/logo$/;
const defaultOrigin = 'https://em.devcongress.org';
const allowedLogoTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function resolveUpstreamOrigin() {
  const raw = process.env.PUBLIC_DEVCON26_API_ORIGIN?.trim() || defaultOrigin;

  try {
    const parsed = new URL(raw);

    if (
      (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)))
      && !parsed.username
      && !parsed.password
    ) {
      return parsed.origin;
    }
  } catch {
    // Fall back to deployed origin.
  }

  return defaultOrigin;
}

/** Read-only local dev/preview middleware keeping browser sponsor fetches same-origin under CSP. */
export function localSponsorsProxy() {
  const configure = (server) => {
    server.middlewares.use(async (request, response, next) => {
      if (!request.url) return next();
      const [pathname, rawSearch = ''] = request.url.split('?');
      const logoMatch = pathname.match(sponsorLogoPattern);

      if (pathname !== sponsorsRelayPath && !logoMatch) return next();

      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.statusCode = 405;
        response.setHeader('Allow', 'GET, HEAD');
        response.end();
        return;
      }

      const upstreamOrigin = resolveUpstreamOrigin();

      try {
        if (pathname === sponsorsRelayPath) {
          const upstream = await fetch(`${upstreamOrigin}/api/public/annual-conference/2026/sponsors`, {
            headers: { Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(8000),
          });

          if (!upstream.ok) {
            response.statusCode = 503;
            response.end();
            return;
          }

          const payload = await upstream.json();

          if (payload && Array.isArray(payload.sponsors)) {
            for (const item of payload.sponsors) {
              if (item && typeof item.id === 'string' && typeof item.logoVersion === 'string' && item.logoVersion) {
                item.logoUrl = `/devcon26/api/sponsors/${encodeURIComponent(item.id)}/logo?v=${encodeURIComponent(item.logoVersion)}`;
              }
            }
          }

          response.statusCode = 200;
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.end(request.method === 'HEAD' ? undefined : JSON.stringify(payload));
          return;
        }

        const sponsorId = logoMatch[1];
        const params = new URLSearchParams(rawSearch);
        const version = params.get('v')?.trim() ?? '';
        const query = /^[A-Za-z0-9_-]{16}$/.test(version) ? `?v=${encodeURIComponent(version)}` : '';
        const upstream = await fetch(
          `${upstreamOrigin}/api/public/annual-conference/2026/sponsors/${encodeURIComponent(sponsorId)}/logo${query}`,
          {
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          },
        );

        if (!upstream.ok) {
          response.statusCode = upstream.status === 404 ? 404 : 503;
          response.end();
          return;
        }

        const contentType = (upstream.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();

        if (!allowedLogoTypes.has(contentType)) {
          response.statusCode = 502;
          response.end();
          return;
        }

        const buffer = Buffer.from(await upstream.arrayBuffer());

        response.statusCode = 200;
        response.setHeader('Content-Type', contentType);
        response.end(request.method === 'HEAD' ? undefined : buffer);
      } catch {
        response.statusCode = 503;
        response.end();
      }
    });
  };

  return {
    name: 'local-devcon26-sponsors',
    apply: 'serve',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
