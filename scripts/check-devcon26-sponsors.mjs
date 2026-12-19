import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const astroRequire = createRequire(require.resolve('astro/package.json'));
const { build } = astroRequire('esbuild');

async function bundle(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'cjs',
    platform: 'browser',
    write: false,
  });
  return result.outputFiles[0].text;
}

const sponsorsModule = { exports: {} };
vm.runInNewContext(await bundle('src/lib/devcon26-sponsors.ts'), {
  module: sponsorsModule,
  exports: sponsorsModule.exports,
  URL,
  AbortSignal,
  window: { location: { hostname: 'devcongress.org' } },
  fetch: async () => ({ ok: false }),
});

const {
  parsePublicSponsorsPayload,
  safeSponsorBackgroundColor,
  safeSponsorLogoUrl,
  safeSponsorWebsiteUrl,
  sponsorsFingerprint,
} = sponsorsModule.exports;

assert.equal(parsePublicSponsorsPayload(null), null);
assert.equal(parsePublicSponsorsPayload({ year: 2025, initialized: true, sponsors: [] }), null);
assert.equal(parsePublicSponsorsPayload({ year: 2026, initialized: 'yes', sponsors: [] }), null);

const emptyInitialized = parsePublicSponsorsPayload({
  year: 2026,
  initialized: true,
  updatedAt: '2026-12-12T10:00:00Z',
  sponsors: [],
});
assert.deepEqual(JSON.parse(JSON.stringify(emptyInitialized)), {
  year: 2026,
  initialized: true,
  updatedAt: '2026-12-12T10:00:00Z',
  sponsors: [],
});

const parsed = parsePublicSponsorsPayload({
  year: 2026,
  initialized: true,
  updatedAt: '2026-12-12T11:00:00Z',
  sponsors: [
    {
      id: 'appyl',
      category: 'sponsors',
      name: 'Appyl',
      url: 'https://appyl.ai',
      backgroundColor: '#F2F0EA',
      logoUrl: 'https://em.devcongress.org/api/public/annual-conference/2026/sponsors/appyl/logo?v=AbCdEfGhIjKlMnOp',
      logoVersion: 'AbCdEfGhIjKlMnOp',
    },
    {
      id: 'dekka',
      category: 'sponsors',
      name: 'Dekka',
      url: 'javascript:alert(1)',
      backgroundColor: 'expression(alert(1))',
      logoUrl: '/images/partners/dekka.png',
      logoVersion: null,
    },
    {
      id: 'giftpal',
      category: 'showcase',
      name: 'GiftPal',
      url: 'https://giftpal.example',
      backgroundColor: null,
      logoUrl: 'https://em.devcongress.org/api/public/annual-conference/2026/sponsors/giftpal/logo?v=ShowcaseLogo01',
      logoVersion: 'ShowcaseLogo01',
    },
    {
      id: '../bad',
      category: 'sponsors',
      name: 'Invalid Slug',
      url: 'https://example.com',
      backgroundColor: '#fff',
      logoUrl: '/images/partners/appyl.png',
      logoVersion: null,
    },
  ],
}, true);

assert.equal(parsed.sponsors.length, 3);
assert.equal(parsed.sponsors[0].logoUrl, '/devcon26/api/sponsors/appyl/logo?v=AbCdEfGhIjKlMnOp');
assert.equal(parsed.sponsors[0].url, 'https://appyl.ai/');
assert.equal(parsed.sponsors[0].backgroundColor, '#F2F0EA');
assert.equal(parsed.sponsors[1].url, null, 'Unsafe javascript: links are stripped to null');
assert.equal(parsed.sponsors[1].backgroundColor, null, 'Non-hex background colors are stripped to null');
assert.equal(parsed.sponsors[1].logoUrl, '/images/partners/dekka.png');
assert.equal(parsed.sponsors[2].category, 'showcase');
assert.equal(parsed.sponsors[2].logoUrl, '/devcon26/api/sponsors/giftpal/logo?v=ShowcaseLogo01');

assert.equal(safeSponsorWebsiteUrl('javascript:alert(1)'), null);
assert.equal(safeSponsorWebsiteUrl('https://user:pass@example.com'), null);
assert.equal(safeSponsorLogoUrl('/images/partners/../secret.png'), null);
assert.equal(safeSponsorBackgroundColor('#f1fef4f2'), '#f1fef4f2');
assert.equal(safeSponsorBackgroundColor('red'), null);
assert.notEqual(
  sponsorsFingerprint(parsed.sponsors),
  sponsorsFingerprint([parsed.sponsors[0]]),
);

// Verify Worker relay behavior (JSON, versioned binary logo, HEAD, and SVG rejection)
const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
let upstreamMode = 'ok';
const relayModule = { exports: {} };
const cacheMap = new Map();

vm.runInNewContext(await bundle('src/lib/devcon26-sponsors-relay.ts'), {
  module: relayModule,
  exports: relayModule.exports,
  URL,
  Headers,
  Request,
  Response,
  AbortSignal,
  caches: {
    default: {
      match: async (req) => {
        const hit = cacheMap.get(req.url);
        return hit ? hit.clone() : undefined;
      },
      put: async (req, res) => {
        cacheMap.set(req.url, res.clone());
      },
    },
  },
  fetch: async (input) => {
    const target = String(input);
    if (upstreamMode === 'fail') return new Response('down', { status: 503 });
    if (target.endsWith('/sponsors')) {
      return new Response(
        JSON.stringify({
          year: 2026,
          initialized: true,
          updatedAt: '2026-12-12T12:00:00Z',
          sponsors: [
            {
              id: 'appyl',
              category: 'sponsors',
              name: 'Appyl',
              url: 'https://appyl.ai',
              backgroundColor: '#F2F0EA',
              logoUrl: 'https://em.devcongress.org/api/public/annual-conference/2026/sponsors/appyl/logo?v=1234567890abcdef',
              logoVersion: '1234567890abcdef',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json', ETag: '"test-etag"' } },
      );
    }
    if (upstreamMode === 'svg') {
      return new Response('<svg></svg>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
    }
    return new Response(PNG_BYTES, { status: 200, headers: { 'Content-Type': 'image/png' } });
  },
});

const { serveDevcon26Sponsors, serveDevcon26SponsorLogo } = relayModule.exports;

const jsonRes = await serveDevcon26Sponsors(new Request('https://devcongress.org/devcon26/api/sponsors'));
assert.equal(jsonRes.status, 200);
assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
const jsonBody = await jsonRes.json();
assert.equal(jsonBody.sponsors[0].logoUrl, '/devcon26/api/sponsors/appyl/logo?v=1234567890abcdef');

const headJsonRes = await serveDevcon26Sponsors(new Request('https://devcongress.org/devcon26/api/sponsors', { method: 'HEAD' }));
assert.equal(headJsonRes.status, 200);
assert.equal(await headJsonRes.text(), '');

const logoRes = await serveDevcon26SponsorLogo(
  new Request('https://devcongress.org/devcon26/api/sponsors/appyl/logo?v=1234567890abcdef'),
  'appyl',
);
assert.equal(logoRes.status, 200);
assert.equal(logoRes.headers.get('content-type'), 'image/png');
assert.equal(logoRes.headers.get('x-content-type-options'), 'nosniff');

cacheMap.clear();
upstreamMode = 'svg';
const svgRejected = await serveDevcon26SponsorLogo(
  new Request('https://devcongress.org/devcon26/api/sponsors/appyl/logo?v=1234567890abcdef'),
  'appyl',
);
assert.equal(svgRejected.status, 502, 'Relay rejects SVG responses from upstream');

const builtIndex = readFileSync('dist/devcon26/index.html', 'utf8');
assert.ok(builtIndex.includes('data-partner-chapters'), 'Built DevCon26 page exposes data-partner-chapters for live hydration and hash anchor alignment');
assert.ok(builtIndex.includes('data-initial-sponsors-fingerprint='), 'Built DevCon26 page includes initial sponsor fingerprint');

console.log('PASS devcon26 sponsors: payload validation, relay caching, HEAD, SVG rejection, URL/color sanitization, and static fallback.');
