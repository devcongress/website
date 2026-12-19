export type Devcon26ResourceKind = 'doc' | 'sheet' | 'slides' | 'folder' | 'form' | 'link';

export interface Devcon26Resource {
  id: string;
  title: string;
  description: string | null;
  url: string;
  kind: Devcon26ResourceKind;
  category: string | null;
  featured: boolean;
  sortOrder: number;
  updatedAt: string;
}

export interface Devcon26ResourcesResponse {
  year: number;
  updatedAt: string | null;
  resources: Devcon26Resource[];
}

export interface Devcon26ResourceKindMeta {
  kind: Devcon26ResourceKind;
  label: string;
  shortBadge: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
  iconKey: Devcon26ResourceKind;
}

export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';
export const EMS_PUBLIC_RESOURCES_PATH = '/api/public/annual-conference/2026/resources';
export const RESOURCES_RELAY_PATH = '/devcon26/api/resources';

export const DEVCON26_RESOURCE_KIND_META: Record<Devcon26ResourceKind, Devcon26ResourceKindMeta> = {
  doc: {
    kind: 'doc',
    label: 'Google Doc',
    shortBadge: 'Doc',
    accentColor: '#2563EB',
    bgColor: '#DBEAFE',
    textColor: '#1E3A8A',
    iconKey: 'doc',
  },
  sheet: {
    kind: 'sheet',
    label: 'Google Sheet',
    shortBadge: 'Sheet',
    accentColor: '#059669',
    bgColor: '#D1FAE5',
    textColor: '#064E3B',
    iconKey: 'sheet',
  },
  slides: {
    kind: 'slides',
    label: 'Slides',
    shortBadge: 'Slides',
    accentColor: '#D97706',
    bgColor: '#FEF3C7',
    textColor: '#78350F',
    iconKey: 'slides',
  },
  folder: {
    kind: 'folder',
    label: 'Drive Folder',
    shortBadge: 'Folder',
    accentColor: '#7C3AED',
    bgColor: '#EDE9FE',
    textColor: '#4C1D95',
    iconKey: 'folder',
  },
  form: {
    kind: 'form',
    label: 'Form',
    shortBadge: 'Form',
    accentColor: '#E8117F',
    bgColor: '#FCE7F3',
    textColor: '#9D174D',
    iconKey: 'form',
  },
  link: {
    kind: 'link',
    label: 'Resource',
    shortBadge: 'Link',
    accentColor: '#111111',
    bgColor: '#F5E642',
    textColor: '#111111',
    iconKey: 'link',
  },
};

const RESOURCE_ID_MAX_LENGTH = 128;
const RESOURCE_TITLE_MAX_LENGTH = 240;
const RESOURCE_DESCRIPTION_MAX_LENGTH = 1000;
const RESOURCE_CATEGORY_MAX_LENGTH = 80;

export function isValidResourceKind(value: unknown): value is Devcon26ResourceKind {
  return (
    value === 'doc' ||
    value === 'sheet' ||
    value === 'slides' ||
    value === 'folder' ||
    value === 'form' ||
    value === 'link'
  );
}

export function getResourceKindMeta(kind: Devcon26ResourceKind): Devcon26ResourceKindMeta {
  return DEVCON26_RESOURCE_KIND_META[kind] ?? DEVCON26_RESOURCE_KIND_META.link;
}

export function safeResourceUrl(value: unknown): string | null {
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

export function parsePublicResourcesPayload(raw: unknown): Devcon26ResourcesResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (typeof record.year !== 'number' || !Number.isInteger(record.year) || !Array.isArray(record.resources)) {
    return null;
  }

  const resources: Devcon26Resource[] = [];

  for (const entry of record.resources) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;

    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const url = safeResourceUrl(item.url);

    if (!id || id.length > RESOURCE_ID_MAX_LENGTH || !title || title.length > RESOURCE_TITLE_MAX_LENGTH || !url) {
      continue;
    }

    const kind: Devcon26ResourceKind = isValidResourceKind(item.kind) ? item.kind : 'link';
    const rawDescription = typeof item.description === 'string' ? item.description.trim() : '';
    const description = rawDescription ? rawDescription.slice(0, RESOURCE_DESCRIPTION_MAX_LENGTH) : null;
    const rawCategory = typeof item.category === 'string' ? item.category.trim() : '';
    const category = rawCategory ? rawCategory.slice(0, RESOURCE_CATEGORY_MAX_LENGTH) : null;
    const featured = typeof item.featured === 'boolean' ? item.featured : false;
    const sortOrder = typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder) ? item.sortOrder : 0;
    const updatedAt = typeof item.updatedAt === 'string' ? item.updatedAt.trim() : '';

    resources.push({
      id,
      title,
      description,
      url,
      kind,
      category,
      featured,
      sortOrder,
      updatedAt,
    });
  }

  return {
    year: record.year,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
    resources,
  };
}

export function sortDevcon26Resources(resources: readonly Devcon26Resource[]): Devcon26Resource[] {
  return [...resources].sort((left, right) => {
    if (left.featured !== right.featured) return left.featured ? -1 : 1;
    if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
    return left.title.localeCompare(right.title, 'en', { sensitivity: 'base' });
  });
}

export function resourceDisplayHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function createResourceKindIcon(kind: Devcon26ResourceKind): SVGSVGElement {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');

  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const addPath = (d: string) => {
    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  };

  switch (kind) {
    case 'doc':
      addPath('M5 2.5h6.5L15 6v11.5H5V2.5Z');
      addPath('M11.5 2.5V6H15M7.5 9.5h5M7.5 12.5h5M7.5 15.5h3.2');
      break;
    case 'sheet':
      addPath('M3.5 4h13v12h-13V4Z');
      addPath('M3.5 8.5h13M3.5 12.2h13M8.5 8.5V16');
      break;
    case 'slides':
      addPath('M3 4.5h14v9H3v-9Z');
      addPath('M10 13.5V17M6.5 17h7M7 9l2.2 1.8L13 7.5');
      break;
    case 'folder':
      addPath('M2.5 5.5A1.5 1.5 0 0 1 4 4h3.5l1.6 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z');
      break;
    case 'form':
      addPath('M5 3h10a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 15 17H5a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 5 3Z');
      addPath('M7 7.5h.01M9.5 7.5h3.5M7 10.5h.01M9.5 10.5h3.5M7 13.5h.01M9.5 13.5h2.5');
      break;
    case 'link':
    default:
      addPath('M8.5 11.5 11.5 8.5M7.2 9.4l-1.9 1.9a2.8 2.8 0 0 0 4 4l1.9-1.9M12.8 10.6l1.9-1.9a2.8 2.8 0 0 0-4-4L8.8 6.6');
      break;
  }

  return svg;
}

export async function fetchDevcon26Resources(
  apiOrigin = DEFAULT_EMS_API_ORIGIN,
): Promise<Devcon26ResourcesResponse | null> {
  const endpoints = [RESOURCES_RELAY_PATH];

  if (apiOrigin) {
    try {
      endpoints.push(new URL(EMS_PUBLIC_RESOURCES_PATH, apiOrigin).toString());
    } catch {
      // Ignore malformed custom origin and rely on same-origin relay.
    }
  }

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(6_000),
      });

      if (!response.ok) continue;
      const parsed = parsePublicResourcesPayload(await response.json());

      if (!parsed) continue;

      return parsed;
    } catch {
      // Fall through to secondary endpoint.
    }
  }

  return null;
}
