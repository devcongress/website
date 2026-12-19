export const MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const MERCH_RELAY_PATH = '/devcon26/api/merch';
export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';

export interface Devcon26MerchVisibility {
  visible: boolean;
  updatedAt: string | null;
}

export function parseMerchVisibility(value: unknown): Devcon26MerchVisibility | null {
  if (!value || typeof value !== 'object') return null;

  const candidate = value as Record<string, unknown>;

  if (typeof candidate.visible !== 'boolean') return null;
  if (candidate.updatedAt !== null && candidate.updatedAt !== undefined && typeof candidate.updatedAt !== 'string') {
    return null;
  }

  return {
    visible: candidate.visible,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : null,
  };
}

export function merchEndpoint(configuredOrigin: string, websiteOrigin: string): string | null {
  try {
    const origin = new URL(configuredOrigin.trim());
    const local = origin.hostname === 'localhost' || origin.hostname === '127.0.0.1';

    if (
      (origin.protocol !== 'https:' && !(local && origin.protocol === 'http:'))
      || origin.username
      || origin.password
      || origin.pathname !== '/'
      || origin.search
      || origin.hash
    ) {
      return null;
    }

    const website = new URL(websiteOrigin);
    const ownedPreview = /^https:\/\/[a-z0-9-]+-devcongress-website\.admins-a7d\.workers\.dev$/.test(website.origin);
    const localWebsite = ['localhost', '127.0.0.1', '[::1]'].includes(website.hostname);
    const isProductionWebsite = website.origin === 'https://devcongress.org' || website.origin === 'https://www.devcongress.org';

    if (origin.origin === DEFAULT_EMS_API_ORIGIN && (isProductionWebsite || ownedPreview || localWebsite)) {
      return MERCH_RELAY_PATH;
    }

    return new URL(MERCH_PATH, origin).href;
  } catch {
    return null;
  }
}

export function isLocalPreviewMerchOverride(): boolean {
  if (typeof window === 'undefined') return false;

  const { hostname, search } = window.location;
  const allowedHost = hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '[::1]'
    || /^[a-z0-9-]+-devcongress-website\.admins-a7d\.workers\.dev$/.test(hostname);

  if (!allowedHost) return false;

  const params = new URLSearchParams(search);

  return params.get('previewMerch') === '1';
}

export async function fetchDevcon26MerchVisibility(configuredOrigin: string): Promise<boolean> {
  if (isLocalPreviewMerchOverride()) return true;

  const endpoint = merchEndpoint(configuredOrigin, window.location.origin);

  if (!endpoint) return false;

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) return false;

    const parsed = parseMerchVisibility(await response.json());

    return parsed?.visible === true;
  } catch {
    return false;
  }
}
