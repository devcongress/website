export type Devcon26SponsorCategory = 'sponsors' | 'media' | 'community' | 'showcase';

export interface Devcon26SponsorChapterMeta {
  id: Devcon26SponsorCategory;
  label: string;
  description: string;
  isSponsor: boolean;
}

export interface Devcon26Sponsor {
  id: string;
  category: Devcon26SponsorCategory;
  name: string;
  url: string | null;
  backgroundColor: string | null;
  logoUrl: string;
  logoVersion: string | null;
}

export interface Devcon26SponsorsResponse {
  year: 2026;
  initialized: boolean;
  updatedAt: string | null;
  sponsors: Devcon26Sponsor[];
}

export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';
export const EMS_PUBLIC_SPONSORS_PATH = '/api/public/annual-conference/2026/sponsors';
export const SPONSORS_RELAY_PATH = '/devcon26/api/sponsors';
export const SPONSOR_LOGO_RELAY_PREFIX = '/devcon26/api/sponsors/';

export const DEVCON26_SPONSOR_CHAPTERS: readonly Devcon26SponsorChapterMeta[] = [
  {
    id: 'sponsors',
    label: 'Sponsors',
    description: 'Backing the venue, accessibility, and full-day conference experience.',
    isSponsor: true,
  },
  {
    id: 'media',
    label: 'Media Partners',
    description: 'Amplifying the stories, sessions, and builders in the room.',
    isSponsor: false,
  },
  {
    id: 'community',
    label: 'Community Partners',
    description: 'Connecting developer circles and ecosystems across Ghana.',
    isSponsor: false,
  },
] as const;

const SPONSOR_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const LOGO_VERSION_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const LOCAL_PARTNER_LOGO_PATTERN = /^\/images\/partners\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,120}$/;

export function isValidSponsorId(id: string): boolean {
  return SPONSOR_ID_PATTERN.test(id);
}

export function isValidSponsorCategory(value: unknown): value is Devcon26SponsorCategory {
  return value === 'sponsors' || value === 'media' || value === 'community' || value === 'showcase';
}

export function safeSponsorWebsiteUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();

  if (trimmed.length > 2048) return null;

  try {
    const parsed = new URL(trimmed);

    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password) {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function safeSponsorBackgroundColor(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();

  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed : null;
}

export function safeSponsorLogoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();

  if (LOCAL_PARTNER_LOGO_PATTERN.test(trimmed) && !trimmed.includes('..')) {
    return trimmed;
  }
  if (trimmed.startsWith(SPONSOR_LOGO_RELAY_PREFIX) && !trimmed.includes('..')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);

    if (
      (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)))
      && !parsed.username
      && !parsed.password
    ) {
      return parsed.toString();
    }

    return null;
  } catch {
    return null;
  }
}

export function sponsorRelayLogoUrl(id: string, version: string | null): string {
  const base = `${SPONSOR_LOGO_RELAY_PREFIX}${encodeURIComponent(id)}/logo`;

  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function parsePublicSponsorsPayload(
  raw: unknown,
  useSameOriginLogoRelay = true,
): Devcon26SponsorsResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (record.year !== 2026 || typeof record.initialized !== 'boolean' || !Array.isArray(record.sponsors)) {
    return null;
  }

  const sponsors: Devcon26Sponsor[] = [];

  for (const entry of record.sponsors) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' && isValidSponsorId(item.id) ? item.id : null;
    const category = isValidSponsorCategory(item.category) ? item.category : null;
    const name = typeof item.name === 'string' ? item.name.trim() : '';

    if (!id || !category || !name || name.length > 160) continue;

    const logoVersion = typeof item.logoVersion === 'string' && LOGO_VERSION_PATTERN.test(item.logoVersion.trim())
      ? item.logoVersion.trim()
      : null;
    const upstreamLogo = safeSponsorLogoUrl(item.logoUrl);
    const logoUrl = logoVersion && useSameOriginLogoRelay
      ? sponsorRelayLogoUrl(id, logoVersion)
      : upstreamLogo;

    if (!logoUrl) continue;

    sponsors.push({
      id,
      category,
      name,
      url: safeSponsorWebsiteUrl(item.url),
      backgroundColor: safeSponsorBackgroundColor(item.backgroundColor),
      logoUrl,
      logoVersion,
    });
  }

  return {
    year: 2026,
    initialized: record.initialized,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
    sponsors,
  };
}

export function sponsorsFingerprint(sponsors: readonly Devcon26Sponsor[]): string {
  return sponsors
    .map((sponsor) => [
      sponsor.category,
      sponsor.id,
      sponsor.name,
      sponsor.url ?? '',
      sponsor.backgroundColor ?? '',
      sponsor.logoVersion ?? sponsor.logoUrl,
    ].join('\u001f'))
    .join('\u001e');
}

export async function fetchDevcon26Sponsors(
  apiOrigin = DEFAULT_EMS_API_ORIGIN,
): Promise<Devcon26SponsorsResponse | null> {
  const endpoints: Array<{ url: string; relayLogos: boolean }> = [
    { url: SPONSORS_RELAY_PATH, relayLogos: true },
  ];

  if (apiOrigin === DEFAULT_EMS_API_ORIGIN) {
    endpoints.push({ url: new URL(EMS_PUBLIC_SPONSORS_PATH, apiOrigin).toString(), relayLogos: false });
  }

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint.url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
      });

      if (!response.ok) continue;
      const parsed = parsePublicSponsorsPayload(await response.json(), endpoint.relayLogos);

      if (!parsed) continue;

      return parsed;
    } catch {
      // Fall through to secondary endpoint or retain built-in static snapshot.
    }
  }

  return null;
}
