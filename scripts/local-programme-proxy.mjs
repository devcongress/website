const localPath = '/__public/devcon26/programme';
const deployedEndpoint = 'https://em.devcongress.org/api/public/annual-conference/2026/programme';

/** Read-only development middleware. Never forwards cookies, tokens or request bodies. */
export function localProgrammeProxy() {
  const configure = (server) => {
    server.middlewares.use(async (request, response, next) => {
      if (request.url?.split('?')[0] !== localPath) return next();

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
