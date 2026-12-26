export const MERCH_PATH = '/api/public/annual-conference/2026/merch';
export const MERCH_RELAY_PATH = '/devcon26/api/merch';
export const MERCH_CHECKOUT_INIT_PATH = '/api/public/annual-conference/2026/merch/checkout/initialize';
export const MERCH_CHECKOUT_VERIFY_PATH = '/api/public/annual-conference/2026/merch/checkout/verify';
export const MERCH_CHECKOUT_INIT_RELAY_PATH = '/devcon26/api/merch/checkout/initialize';
export const MERCH_CHECKOUT_VERIFY_RELAY_PATH = '/devcon26/api/merch/checkout/verify';
export const MERCH_LAST_REF_SESSION_KEY = 'devcon26_merch_last_ref';
export const DEFAULT_PROCESSING_FEE_RATE_BPS = 195;
export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';
export const DEFAULT_MERCH_PICKUP_LOCATION = 'Accra Digital Center';

const ITEM_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const DEFAULT_SHIRT_SIZES = ['S', 'M', 'L', 'XL', '2XL'];

export type MerchPaymentMode = 'live' | 'test';

export interface Devcon26MerchItem {
  id: string;
  kind: 'shirt' | 'tote';
  name: string;
  description: string;
  material: string;
  detail: string;
  imageUrl: string | null;
  imageVersion: string | null;
  priceMinor: number | null;
  availableForSale: boolean;
  availableSizes: string[];
}

export interface Devcon26MerchPayload {
  visible: boolean;
  pickupLocation: string;
  updatedAt: string | null;
  paymentMode: MerchPaymentMode;
  processingFeeRateBasisPoints: number;
  checkoutReady: boolean;
  items: Devcon26MerchItem[];
}

export function formatMerchCardPrice(priceMinor: number): string {
  const whole = priceMinor % 100 === 0;

  return 'GHS ' + new Intl.NumberFormat('en-GH', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(priceMinor / 100);
}

export function formatMerchAmount(amountMinor: number): string {
  return 'GHS ' + new Intl.NumberFormat('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function calculateMerchBreakdown(
  subtotalMinor: number,
  feeRateBasisPoints = DEFAULT_PROCESSING_FEE_RATE_BPS,
): { processingFeeMinor: number; totalMinor: number } {
  if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0) {
    return { processingFeeMinor: 0, totalMinor: 0 };
  }

  const rateBps = Number.isSafeInteger(feeRateBasisPoints) && feeRateBasisPoints > 0 && feeRateBasisPoints < 10_000
    ? feeRateBasisPoints
    : DEFAULT_PROCESSING_FEE_RATE_BPS;
  const totalMinor = Math.ceil((subtotalMinor * 10_000) / (10_000 - rateBps));
  const processingFeeMinor = Math.max(0, totalMinor - subtotalMinor);

  return { processingFeeMinor, totalMinor };
}

export function safePaystackCheckoutUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null;

  try {
    const parsed = new URL(raw.trim());

    if (
      parsed.protocol !== 'https:'
      || (parsed.hostname !== 'checkout.paystack.com' && !parsed.hostname.endsWith('.paystack.com'))
      || parsed.username
      || parsed.password
      || parsed.port
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function isValidMerchItemId(id: string): boolean {
  return ITEM_ID_PATTERN.test(id);
}

export function safeMerchImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  if (!trimmed) return null;
  if (trimmed.startsWith('/devcon26/api/merch/') || trimmed.startsWith('/devcon/api/')) return trimmed;

  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;

    return parsed.href;
  } catch {
    return null;
  }
}

function emptyMerchPayload(visible: boolean): Devcon26MerchPayload {
  return {
    visible,
    pickupLocation: DEFAULT_MERCH_PICKUP_LOCATION,
    updatedAt: null,
    paymentMode: 'test',
    processingFeeRateBasisPoints: DEFAULT_PROCESSING_FEE_RATE_BPS,
    checkoutReady: false,
    items: [],
  };
}

export function parseMerchPayload(value: unknown, useSameOriginRelay = false): Devcon26MerchPayload | null {
  if (!value || typeof value !== 'object') return null;

  const candidate = value as Record<string, unknown>;

  if (typeof candidate.visible !== 'boolean') return null;
  if (candidate.updatedAt !== null && candidate.updatedAt !== undefined && typeof candidate.updatedAt !== 'string') {
    return null;
  }

  const paymentMode: MerchPaymentMode = candidate.paymentMode === 'live' ? 'live' : 'test';
  const rawFeeBps = candidate.processingFeeRateBasisPoints;
  const processingFeeRateBasisPoints = Number.isSafeInteger(rawFeeBps)
    && (rawFeeBps as number) > 0
    && (rawFeeBps as number) < 10_000
    ? (rawFeeBps as number)
    : DEFAULT_PROCESSING_FEE_RATE_BPS;
  const checkoutReady = candidate.checkoutReady === true;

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
    const priceMinor = Number.isSafeInteger(item.priceMinor) && (item.priceMinor as number) > 0
      ? (item.priceMinor as number)
      : null;
    const availableForSale = item.availableForSale === true;
    const availableSizes = Array.isArray(item.availableSizes)
      ? item.availableSizes
        .filter((size): size is string => typeof size === 'string' && size.trim().length > 0 && size.trim().length <= 24)
        .map((size) => size.trim())
      : (kind === 'shirt' ? [...DEFAULT_SHIRT_SIZES] : []);

    items.push({
      id,
      kind,
      name,
      description,
      material,
      detail,
      imageUrl,
      imageVersion,
      priceMinor,
      availableForSale,
      availableSizes,
    });
  }

  return {
    visible: candidate.visible,
    pickupLocation: typeof candidate.pickupLocation === 'string' && candidate.pickupLocation.trim()
      ? candidate.pickupLocation.trim()
      : DEFAULT_MERCH_PICKUP_LOCATION,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : null,
    paymentMode,
    processingFeeRateBasisPoints,
    checkoutReady,
    items,
  };
}

function resolveMerchEndpoint(
  configuredOrigin: string,
  websiteOrigin: string,
  upstreamPath: string,
  relayPath: string,
): string | null {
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
      return relayPath;
    }

    return new URL(upstreamPath, origin).href;
  } catch {
    return null;
  }
}

export function merchEndpoint(configuredOrigin: string, websiteOrigin: string): string | null {
  return resolveMerchEndpoint(configuredOrigin, websiteOrigin, MERCH_PATH, MERCH_RELAY_PATH);
}

export function merchCheckoutInitEndpoint(configuredOrigin: string, websiteOrigin: string): string | null {
  return resolveMerchEndpoint(configuredOrigin, websiteOrigin, MERCH_CHECKOUT_INIT_PATH, MERCH_CHECKOUT_INIT_RELAY_PATH);
}

export function merchCheckoutVerifyEndpoint(configuredOrigin: string, websiteOrigin: string): string | null {
  return resolveMerchEndpoint(configuredOrigin, websiteOrigin, MERCH_CHECKOUT_VERIFY_PATH, MERCH_CHECKOUT_VERIFY_RELAY_PATH);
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
    return emptyMerchPayload(forcePreview);
  }

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return emptyMerchPayload(forcePreview);
    }

    const parsed = parseMerchPayload(await response.json(), false);

    if (!parsed) {
      return emptyMerchPayload(forcePreview);
    }

    return {
      ...parsed,
      visible: forcePreview || parsed.visible,
    };
  } catch {
    return emptyMerchPayload(forcePreview);
  }
}
