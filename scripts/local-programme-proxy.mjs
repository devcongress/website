const localPath = '/__public/devcon26/programme';
const localPhotoPattern = /^\/devcon26\/api\/programme\/speakers\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/photo$/i;
const deployedEndpoint = 'https://em.devcongress.org/api/public/annual-conference/2026/programme';
const deployedPhotoPrefix = 'https://em.devcongress.org/api/public/annual-conference/2026/programme/speakers';

/** Read-only development middleware. Never forwards cookies, tokens or request bodies. */
export function localProgrammeProxy() {
  const configure = (server) => {
    server.middlewares.use(async (request, response, next) => {
      const [pathname = '', query = ''] = (request.url ?? '').split('?');
      const photoMatch = pathname.match(localPhotoPattern);

      if (photoMatch) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.statusCode = 405;
          response.setHeader('Allow', 'GET, HEAD');
          response.end();
          return;
        }

        try {
          const params = new URLSearchParams(query);
          const version = params.get('v')?.trim() ?? '';
          const upstreamUrl = new URL(`${deployedPhotoPrefix}/${encodeURIComponent(photoMatch[1])}/photo`);

          if (/^[A-Za-z0-9_-]{16}$/.test(version)) upstreamUrl.searchParams.set('v', version);
          const upstream = await fetch(upstreamUrl, {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(10000),
          });
          const bytes = Buffer.from(await upstream.arrayBuffer());

          response.statusCode = upstream.status;
          response.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
          response.setHeader('Cache-Control', 'no-store');
          response.end(request.method === 'HEAD' ? undefined : bytes);
        } catch {
          response.statusCode = 502;
          response.end();
        }
        return;
      }

      if (pathname !== localPath) return next();

      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Content-Type', 'application/json');

      if (request.method !== 'GET') {
        response.statusCode = 405;
        response.setHeader('Allow', 'GET');
        response.end(JSON.stringify({ error: 'Local programme preview is read-only.' }));
        return;
      }

      try {
        const upstream = await fetch(deployedEndpoint, {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
        });
        const body = await upstream.text();

        response.statusCode = upstream.status;
        response.end(body);
      } catch {
        response.statusCode = 502;
        response.end(JSON.stringify({ error: 'Unable to load deployed programme.' }));
      }
    });
  };

  return {
    name: 'local-devcon26-programme',
    apply: 'serve',
    configureServer: configure,
    configurePreviewServer: configure,
  };
}
