export const MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const MERCH_RELAY_PATH = '/devcon26/api/merch';
export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';

const ITEM_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;

export interface Devcon26MerchItem {
  id: string;
  kind: 'shirt' | 'tote';
  name: string;
  description: string;
  material: string;
  detail: string;
  imageUrl: string | null;
  imageVersion: string | null;
}

export interface Devcon26MerchPayload {
  visible: boolean;
  updatedAt: string | null;
  items: Devcon26MerchItem[];
}

export function isValidMerchItemId(id: string): boolean {
  return ITEM_ID_PATTERN.test(id);
}

export function safeMerchImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  if (!trimmed) return null;
  if (trimmed.startsWith('/devcon26/api/merch/')) return trimmed;

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;

    return parsed.href;
  } catch {
    return null;
  }
}

export function parseMerchPayload(value: unknown, useSameOriginRelay = false): Devcon26MerchPayload | null {
  if (!value || typeof value !== 'object') return null;

  const candidate = value as Record<string, unknown>;

  if (typeof candidate.visible !== 'boolean') return null;
  if (candidate.updatedAt !== null && candidate.updatedAt !== undefined && typeof candidate.updatedAt !== 'string') {
    return null;
  }

  const rawItems = Array.isArray(candidate.items) ? candidate.items : [];
  const items: Devcon26MerchItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';

    if (!isValidMerchItemId(id)) continue;
    const kind = item.kind === 'tote' ? 'tote' : item.kind === 'shirt' ? 'shirt' : null;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const description = typeof item.description === 'string' ? item.description.trim() : '';
    const material = typeof item.material === 'string' ? item.material.trim() : '';
    const detail = typeof item.detail === 'string' ? item.detail.trim() : '';

    if (!kind || !name) continue;

    const imageVersion = typeof item.imageVersion === 'string' && VERSION_PATTERN.test(item.imageVersion)
      ? item.imageVersion
      : null;
    const rawUrl = safeMerchImageUrl(item.imageUrl);
    const imageUrl = useSameOriginRelay && imageVersion
      ? `${MERCH_RELAY_PATH}/${encodeURIComponent(id)}/image?v=${encodeURIComponent(imageVersion)}`
      : rawUrl;

    items.push({
      id,
      kind,
      name,
      description,
      material,
      detail,
      imageUrl,
      imageVersion,
    });
  }

  return {
    visible: candidate.visible,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : null,
    items,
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

export async function fetchDevcon26MerchPayload(configuredOrigin: string): Promise<Devcon26MerchPayload> {
  const forcePreview = isLocalPreviewMerchOverride();
  const endpoint = merchEndpoint(configuredOrigin, window.location.origin);

  if (!endpoint) {
    return { visible: forcePreview, updatedAt: null, items: [] };
  }

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return { visible: forcePreview, updatedAt: null, items: [] };
    }

    const parsed = parseMerchPayload(await response.json(), false);

    if (!parsed) {
      return { visible: forcePreview, updatedAt: null, items: [] };
    }

    return {
      ...parsed,
      visible: forcePreview || parsed.visible,
    };
  } catch {
    return { visible: forcePreview, updatedAt: null, items: [] };
  }
}
