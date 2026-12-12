// @ts-check
import { defineConfig } from 'astro/config';
import { localAttendanceRelay } from './scripts/local-attendance-relay.mjs';
import { localCfpProxy } from './scripts/local-cfp-proxy.mjs';
import { localProgrammeProxy } from './scripts/local-programme-proxy.mjs';
import { localSponsorsProxy } from './scripts/local-sponsors-proxy.mjs';

export default defineConfig({
  site: 'https://devcongress.org',
  base: '/',
  output: 'static',
  vite: {
    plugins: [localCfpProxy(), localAttendanceRelay(), localProgrammeProxy(), localSponsorsProxy()],
  },
  markdown: {
    syntaxHighlight: false,
  },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self' https://em.devcongress.org",
        "img-src 'self' data: blob: https:",
        "font-src 'self' https://fonts.gstatic.com",
        "connect-src 'self' https://em.devcongress.org https://dvevcongress.goatcounter.com https://gc.zgo.at https://challenges.cloudflare.com",
        "frame-src https://www.youtube-nocookie.com https://www.youtube.com https://challenges.cloudflare.com https://pages.inttegro.com",
        "worker-src 'self' blob:",
        'upgrade-insecure-requests',
      ],
      scriptDirective: {
        resources: ["'self'", 'https://gc.zgo.at', 'https://challenges.cloudflare.com', 'https://js.inttegro.com'],
      },
      styleDirective: {
        resources: [
          { resource: "'self'", kind: 'element' },
          { resource: 'https://fonts.googleapis.com', kind: 'element' },
          // Inttegro's hosted runtime applies container styles at runtime.
          { resource: "'unsafe-inline'", kind: 'element' },
          { resource: "'unsafe-inline'", kind: 'attribute' },
        ],
      },
    },
  },
});
