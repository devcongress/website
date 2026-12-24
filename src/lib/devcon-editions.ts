export type DevconEditionStatus = 'concluded' | 'upcoming' | 'coming_soon';

export interface DevconEditionSummary {
  year: number;
  name: string;
  label: string;
  provisionalDate: string | null;
  dateStatus: 'provisional' | 'confirmed';
  status: DevconEditionStatus;
}

export interface DevconEditionsResponse {
  editions: DevconEditionSummary[];
}

export interface DevconSpeakerSlide {
  id: string;
  label: string;
  kind: 'file' | 'link';
  url: string;
  fileName: string | null;
  sizeBytes: number | null;
}

export interface DevconEditionSpeaker {
  id: string;
  name: string;
  category: string;
  role: string | null;
  organization: string | null;
  bio: string;
  profileUrl: string | null;
  photoUrl: string | null;
  photoVersion: string | null;
  talkTitle: string;
  talkAbstract: string | null;
  topic: string | null;
  sessionType: string | null;
  slides: DevconSpeakerSlide[];
}

export interface DevconEditionSpeakersResponse {
  year: number;
  updatedAt: string | null;
  speakers: DevconEditionSpeaker[];
}

export const DEFAULT_EMS_API_ORIGIN = 'https://em.devcongress.org';
export const EMS_PUBLIC_EDITIONS_PATH = '/api/public/annual-conference/editions';
export const DEVCON_EDITIONS_RELAY_PATH = '/devcon/api/editions';

export const FALLBACK_DEVCON_EDITIONS: DevconEditionSummary[] = [
  {
    year: 2027,
    name: 'DevCon27',
    label: 'December 2027',
    provisionalDate: null,
    dateStatus: 'provisional',
    status: 'coming_soon',
  },
  {
    year: 2026,
    name: 'DevCon26',
    label: 'December 2026',
    provisionalDate: '2026-12-19',
    dateStatus: 'confirmed',
    status: 'concluded',
  },
];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;

export function isValidConferenceYear(raw: string): boolean {
  return /^\d{4}$/.test(raw);
}

export function isValidUuid(raw: string): boolean {
  return UUID_PATTERN.test(raw);
}

export function safeExternalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();

  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;

    return parsed.href;
  } catch {
    return null;
  }
}

export function shortEditionName(year: number): string {
  return `DevCon${String(year).slice(-2)}`;
}

export function formatEditionDate(isoDate: string | null, dateStatus: 'provisional' | 'confirmed'): string {
  if (!isoDate) return 'Date to be confirmed';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);

  if (!match) return dateStatus === 'confirmed' ? isoDate : 'Date to be confirmed';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);

  return formatted;
}

export function parsePublicEditionsPayload(raw: unknown): DevconEditionsResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { editions?: unknown };

  if (!Array.isArray(candidate.editions)) return null;
  const editions: DevconEditionSummary[] = [];

  for (const item of candidate.editions) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const year = typeof row.year === 'number' && Number.isInteger(row.year) && row.year >= 2000 && row.year <= 2200
      ? row.year
      : null;

    if (!year) continue;
    const status: DevconEditionStatus = row.status === 'concluded' || row.status === 'upcoming' || row.status === 'coming_soon'
      ? row.status
      : 'coming_soon';
    const dateStatus = row.dateStatus === 'confirmed' ? 'confirmed' : 'provisional';

    editions.push({
      year,
      name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : shortEditionName(year),
      label: typeof row.label === 'string' && row.label.trim() ? row.label.trim() : `December ${year}`,
      provisionalDate: typeof row.provisionalDate === 'string' && row.provisionalDate.trim() ? row.provisionalDate.trim() : null,
      dateStatus,
      status,
    });
  }

  editions.sort((a, b) => b.year - a.year);

  return { editions };
}

export function parseEditionSpeakersPayload(
  raw: unknown,
  year: number,
  useRelayUrls = false,
): DevconEditionSpeakersResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as { updatedAt?: unknown; speakers?: unknown };

  if (!Array.isArray(candidate.speakers)) return null;
  const speakers: DevconEditionSpeaker[] = [];

  for (const item of candidate.speakers) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === 'string' && isValidUuid(row.id) ? row.id : null;
    const name = typeof row.name === 'string' ? row.name.trim() : '';

    if (!id || !name) continue;
    const photoVersion = typeof row.photoVersion === 'string' && VERSION_PATTERN.test(row.photoVersion)
      ? row.photoVersion
      : null;
    const rawPhotoUrl = typeof row.photoUrl === 'string' ? row.photoUrl.trim() : null;
    const photoUrl = photoVersion && useRelayUrls
      ? `/devcon/api/${year}/speakers/${encodeURIComponent(id)}/photo?v=${encodeURIComponent(photoVersion)}`
      : rawPhotoUrl && (rawPhotoUrl.startsWith('/devcon/api/') || rawPhotoUrl.startsWith('/images/') || safeExternalHttpUrl(rawPhotoUrl))
        ? rawPhotoUrl
        : null;

    const slides: DevconSpeakerSlide[] = [];

    if (Array.isArray(row.slides)) {
      for (const slideItem of row.slides) {
        if (!slideItem || typeof slideItem !== 'object') continue;
        const slide = slideItem as Record<string, unknown>;
        const slideId = typeof slide.id === 'string' && slide.id.trim() ? slide.id.trim() : null;
        const kind = slide.kind === 'file' ? 'file' : slide.kind === 'link' ? 'link' : null;
        const label = typeof slide.label === 'string' && slide.label.trim() ? slide.label.trim() : 'Slides';

        if (!slideId || !kind) continue;

        if (kind === 'file' && isValidUuid(slideId)) {
          const url = useRelayUrls
            ? `/devcon/api/${year}/speakers/${encodeURIComponent(id)}/slides/${encodeURIComponent(slideId)}`
            : safeExternalHttpUrl(slide.url);

          if (!url) continue;
          slides.push({
            id: slideId,
            label,
            kind: 'file',
            url,
            fileName: typeof slide.fileName === 'string' ? slide.fileName : label,
            sizeBytes: typeof slide.sizeBytes === 'number' && Number.isFinite(slide.sizeBytes) ? slide.sizeBytes : null,
          });
        } else if (kind === 'link') {
          const safeUrl = safeExternalHttpUrl(slide.url);

          if (!safeUrl) continue;
          slides.push({
            id: slideId,
            label,
            kind: 'link',
            url: safeUrl,
            fileName: null,
            sizeBytes: null,
          });
        }
      }
    }

    speakers.push({
      id,
      name,
      category: typeof row.category === 'string' && row.category.trim() ? row.category.trim() : 'speaker',
      role: typeof row.role === 'string' && row.role.trim() ? row.role.trim() : null,
      organization: typeof row.organization === 'string' && row.organization.trim() ? row.organization.trim() : null,
      bio: typeof row.bio === 'string' ? row.bio.trim() : '',
      profileUrl: safeExternalHttpUrl(row.profileUrl),
      photoUrl,
      photoVersion,
      talkTitle: typeof row.talkTitle === 'string' ? row.talkTitle.trim() : '',
      talkAbstract: typeof row.talkAbstract === 'string' && row.talkAbstract.trim() ? row.talkAbstract.trim() : null,
      topic: typeof row.topic === 'string' && row.topic.trim() ? row.topic.trim() : null,
      sessionType: typeof row.sessionType === 'string' && row.sessionType.trim() ? row.sessionType.trim() : null,
      slides,
    });
  }

  return {
    year,
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : null,
    speakers,
  };
}
