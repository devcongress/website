import { DEFAULT_EMS_API_ORIGIN, MERCH_PATH, parseMerchVisibility } from './devcon26-merch';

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

    const parsed = parseMerchVisibility(await upstream.json());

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
