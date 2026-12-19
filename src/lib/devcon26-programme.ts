import { z } from 'zod';

const roomValues = ['main_hall', 'room_2', 'room_3', 'main_hall_room_2', 'all_rooms'] as const;
type ProgrammeRoom = (typeof roomValues)[number];
type RoomFilter = 'all' | 'main_hall' | 'room_2' | 'room_3';

const ROOM_LABELS: Record<ProgrammeRoom, string> = {
  main_hall: 'Main Hall',
  room_2: 'Room 2',
  room_3: 'Room 3',
  main_hall_room_2: 'Main Hall + Room 2',
  all_rooms: 'All rooms',
};

const AVATAR_TONES = ['sand', 'blush', 'ochre', 'sage', 'stone'] as const;
const LONG_DESCRIPTION_THRESHOLD = 160;

const programmeRowSchema = z.object({
  id: z.string(),
  time: z.string(),
  slotId: z.string().optional(),
  room: z.enum(roomValues).optional(),
  speaker: z.string().optional(),
  title: z.string(),
  description: z.string(),
  type: z.string(),
  speakers: z.array(z.object({
    id: z.string(),
    name: z.string(),
    photoUrl: z.string().nullable(),
    role: z.string().max(80).nullable().optional(),
    externalUrl: z.string().max(2048).nullable().optional(),
  })),
  sponsorIds: z.array(z.string()).optional(),
});

const programmeSponsorSchema = z.object({
  id: z.string(),
  name: z.string(),
  logo: z.string(),
  url: z.string().nullable().optional(),
  backgroundColor: z.string().nullable().optional(),
});

const programmeSchema = z.object({
  year: z.literal(2026),
  rows: z.array(programmeRowSchema),
});

type ProgrammeRow = z.infer<typeof programmeRowSchema>;
type ProgrammeSponsor = z.infer<typeof programmeSponsorSchema>;
type SpeakerEntry = {
  id: string;
  name: string;
  photoUrl: string | null;
  role?: string | null;
  externalUrl?: string | null;
};

type SpeakerBioTarget = {
  spread: HTMLElement;
  bioId: string;
};

type SpeakerNameSlot = {
  person: HTMLElement;
  textWrap: HTMLElement | null;
  speaker: SpeakerEntry;
};

type SponsorRowSlot = {
  session: HTMLElement;
  sponsorIds: string[];
  isSpotlight: boolean;
};

const HEX_BG_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

type ProgrammeSlot = {
  key: string;
  time: string;
  rows: ProgrammeRow[];
};

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null;

  try {
    const url = new URL(value);

    if (url.username || url.password) return null;

    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const EMS_PROGRAMME_PHOTO_PATH = /^\/api\/public\/annual-conference\/2026\/programme\/speakers\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/photo$/i;
const PHOTO_VERSION_PATTERN = /^[A-Za-z0-9_-]{16}$/;

function safePhotoUrl(value: string | null): string | null {
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;

  const validated = safeHttpUrl(value);

  if (!validated) return null;

  try {
    const parsed = new URL(validated);
    const match = parsed.origin === 'https://em.devcongress.org'
      ? parsed.pathname.match(EMS_PROGRAMME_PHOTO_PATH)
      : null;

    if (match) {
      const version = parsed.searchParams.get('v')?.trim() ?? '';
      const relayPath = `/devcon26/api/programme/speakers/${match[1].toLowerCase()}/photo`;

      return PHOTO_VERSION_PATTERN.test(version)
        ? `${relayPath}?v=${encodeURIComponent(version)}`
        : relayPath;
    }
  } catch {
    return validated;
  }

  return validated;
}

function isKeynoteRow(row: ProgrammeRow): boolean {
  return row.type === 'keynote' || /\bkeynote\b/i.test(row.title);
}

function isOpeningRow(row: ProgrammeRow): boolean {
  return /\b(opening|welcome)\b/i.test(row.title);
}

function isSponsorSpotlightRow(row: ProgrammeRow): boolean {
  return row.type === 'sponsor_spotlight'
    || /^sponsorship\s+spotlight$/i.test(row.speaker?.trim() ?? '');
}

function resolveRoom(row: ProgrammeRow): ProgrammeRoom {
  return row.room ?? 'main_hall';
}

function isBreakRow(row: ProgrammeRow): boolean {
  if (row.type === 'break') return true;
  if (row.speakers.length > 0 || row.speaker?.trim()) return false;

  return /\b(break|lunch)\b/i.test(row.title);
}

function matchesRoomFilter(room: ProgrammeRoom, filter: RoomFilter): boolean {
  if (filter === 'all' || room === 'all_rooms') return true;
  if (filter === 'main_hall') return room === 'main_hall' || room === 'main_hall_room_2';
  if (filter === 'room_2') return room === 'room_2' || room === 'main_hall_room_2';

  return room === filter;
}

function resolveDayPart(time: string): string | null {
  const match = time.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i);

  if (!match) return null;
  let hour = Number(match[1]);
  const meridiem = match[3]?.toUpperCase();

  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (!meridiem && hour >= 1 && hour <= 6) hour += 12;

  if (hour < 12) return 'Morning';
  if (hour < 14) return 'Midday';

  return 'Afternoon';
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => /[a-z0-9]/i.test(part));

  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();

  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function avatarToneForName(name: string): (typeof AVATAR_TONES)[number] {
  let hash = 0;

  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }

  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function createAvatarPlaceholder(name: string, size: 'sm' | 'lg'): HTMLSpanElement {
  const placeholder = document.createElement('span');

  placeholder.className = size === 'lg' ? 'speaker-avatar-fallback speaker-avatar-fallback-lg' : 'speaker-avatar-fallback';
  placeholder.setAttribute('data-avatar-tone', avatarToneForName(name));
  placeholder.setAttribute('aria-hidden', 'true');
  placeholder.textContent = getInitials(name);

  return placeholder;
}

function createSpeakerAvatar(speaker: SpeakerEntry, size: 'sm' | 'lg'): HTMLElement {
  const frame = document.createElement('span');
  const photoUrl = safePhotoUrl(speaker.photoUrl);

  frame.className = size === 'lg' ? 'speaker-avatar speaker-avatar-lg' : 'speaker-avatar';
  frame.setAttribute('aria-hidden', 'true');

  if (photoUrl) {
    const photo = document.createElement('img');

    photo.src = photoUrl;
    photo.alt = '';
    photo.loading = 'lazy';
    photo.referrerPolicy = 'no-referrer';
    photo.addEventListener('error', () => {
      photo.remove();
      frame.append(createAvatarPlaceholder(speaker.name, size));
    }, { once: true });
    frame.append(photo);
  } else {
    frame.append(createAvatarPlaceholder(speaker.name, size));
  }

  return frame;
}

function normalizeSpeakerName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function readSpreadSpeakerName(spread: HTMLElement): string {
  const first = spread.querySelector('.speaker-name-first')?.textContent?.trim() ?? '';
  const rest = spread.querySelector('.speaker-name-rest')?.textContent?.trim() ?? '';

  if (first || rest) return normalizeSpeakerName([first, rest].filter(Boolean).join(' '));

  return normalizeSpeakerName(spread.querySelector('.speaker-name')?.textContent ?? '');
}

function findSpeakerBioTarget(speaker: SpeakerEntry): SpeakerBioTarget | null {
  if (typeof document.querySelector !== 'function') return null;

  const speakersRoot = document.querySelector('[data-devcon26-speakers]');

  if (!speakersRoot) return null;

  const spreads = Array.from(speakersRoot.querySelectorAll<HTMLElement>('[data-speaker-spread]'));
  const normalizedName = normalizeSpeakerName(speaker.name);
  let matchedSpread: HTMLElement | undefined;

  if (!speaker.id.startsWith('name:') && !speaker.id.startsWith('website:')) {
    matchedSpread = spreads.find((spread) => spread.getAttribute('data-speaker-id') === speaker.id);
  }

  if (!matchedSpread && normalizedName) {
    matchedSpread = spreads.find((spread) => readSpreadSpeakerName(spread) === normalizedName);
  }

  if (!matchedSpread) return null;

  const targetId = matchedSpread.getAttribute('data-speaker-id');
  const bioEl = matchedSpread.querySelector<HTMLElement>('[id^="speaker-bio-"]');
  const bioId = bioEl?.id || (targetId ? `speaker-bio-${targetId}` : '');

  return bioId ? { spread: matchedSpread, bioId } : null;
}

function createSpeakerNameElement(speaker: SpeakerEntry, linkToBio: boolean): HTMLElement {
  const externalHref = safeExternalUrl(speaker.externalUrl);

  if (externalHref) {
    const link = document.createElement('a');

    link.className = 'programme-speaker-name programme-speaker-link';
    link.href = externalHref;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = speaker.name;

    return link;
  }

  const target = linkToBio ? findSpeakerBioTarget(speaker) : null;

  if (!target) {
    const name = document.createElement('span');

    name.className = 'programme-speaker-name';
    name.textContent = speaker.name;

    return name;
  }

  const link = document.createElement('a');

  link.className = 'programme-speaker-name programme-speaker-link';
  link.href = `#${target.bioId}`;
  link.textContent = speaker.name;
  link.addEventListener('click', (event) => {
    event?.preventDefault?.();

    const currentTarget = findSpeakerBioTarget(speaker) ?? target;
    const reducedMotion = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    currentTarget.spread.classList?.remove('is-reveal-pending');
    currentTarget.spread.scrollIntoView?.({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    });

    if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
      window.history.replaceState(null, '', `#${currentTarget.bioId}`);
    }
  });

  return link;
}

function parseProgrammeSponsors(root: HTMLElement): Map<string, ProgrammeSponsor> {
  const raw = root.getAttribute('data-programme-sponsors');

  if (!raw) return new Map();

  try {
    const parsed = z.array(programmeSponsorSchema).safeParse(JSON.parse(raw));

    return parsed.success ? new Map(parsed.data.map((item) => [item.id, item])) : new Map();
  } catch {
    return new Map();
  }
}

function safeLogoUrl(value: string): string | null {
  return safePhotoUrl(value);
}

function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;

  return safeHttpUrl(value);
}

function renderSessionSponsors(
  session: HTMLElement,
  sponsorIds: readonly string[],
  sponsorMap: ReadonlyMap<string, ProgrammeSponsor>,
  isSpotlight = false,
): void {
  const existing = session.querySelector('.programme-row-sponsors');

  if (existing) existing.remove();
  session.removeAttribute('data-has-sponsors');

  const matchedSponsors = sponsorIds
    .map((id) => sponsorMap.get(id))
    .filter((sponsor): sponsor is ProgrammeSponsor => Boolean(sponsor));

  const logoHolders: HTMLElement[] = [];

  for (const sponsor of matchedSponsors) {
    const href = safeExternalUrl(sponsor.url);
    const logoSrc = safeLogoUrl(sponsor.logo);

    if (!logoSrc) continue;

    const holder = href ? document.createElement('a') : document.createElement('span');
    const logo = document.createElement('img');

    holder.className = 'programme-sponsor-link';
    if (href) {
      const anchor = holder as HTMLAnchorElement;

      anchor.href = href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.setAttribute(
        'aria-label',
        isSpotlight
          ? `${sponsor.name} — Sponsorship Spotlight (opens in a new tab)`
          : `Supported by ${sponsor.name} (opens in a new tab)`,
      );
    }
    if (sponsor.backgroundColor && HEX_BG_PATTERN.test(sponsor.backgroundColor.trim())) {
      holder.style.backgroundColor = sponsor.backgroundColor.trim();
    }

    logo.src = logoSrc;
    logo.alt = sponsor.name;
    logo.loading = 'lazy';
    logo.decoding = 'async';
    holder.append(logo);
    logoHolders.push(holder);
  }

  if (!logoHolders.length && !isSpotlight) return;

  const sponsorsWrap = document.createElement('div');
  const label = document.createElement('span');

  session.setAttribute('data-has-sponsors', 'true');
  sponsorsWrap.className = isSpotlight
    ? 'programme-row-sponsors programme-row-sponsors--spotlight'
    : 'programme-row-sponsors';
  label.className = 'programme-sponsors-label';
  label.textContent = isSpotlight ? 'Sponsorship Spotlight' : 'Supported by';
  if (isSpotlight) {
    sponsorsWrap.append(...logoHolders, label);
  } else {
    sponsorsWrap.append(label, ...logoHolders);
  }
  session.append(sponsorsWrap);
}

function groupRowsIntoSlots(rows: ProgrammeRow[]): ProgrammeSlot[] {
  const slots: ProgrammeSlot[] = [];
  const bySlotId = new Map<string, ProgrammeSlot>();

  for (const row of rows) {
    const slotKey = row.slotId?.trim();

    if (slotKey && bySlotId.has(slotKey)) {
      bySlotId.get(slotKey)!.rows.push(row);
      continue;
    }

    const slot: ProgrammeSlot = {
      key: slotKey || row.id,
      time: row.time,
      rows: [row],
    };

    slots.push(slot);
    if (slotKey) bySlotId.set(slotKey, slot);
  }

  return slots;
}

function rowSpeakers(row: ProgrammeRow): SpeakerEntry[] {
  if (row.speakers.length > 0) {
    return row.speakers.map((speaker) => {
      const isKeynoteSpeaker = isKeynoteRow(row) || /elsie\s+kauffman/i.test(speaker.name);

      if (!isKeynoteSpeaker) return speaker;

      return {
        ...speaker,
        photoUrl: speaker.photoUrl || '/images/speakers/dr-elsie-kauffman.jpg',
        externalUrl: speaker.externalUrl || 'https://www.linkedin.com/in/elsie-effah-kaufmann/',
      };
    });
  }

  const fallback = row.speaker?.trim();

  if (fallback && isSponsorSpotlightRow(row)) {
    return [];
  }

  if (fallback) {
    const isKeynoteSpeaker = isKeynoteRow(row) || /elsie\s+kauffman/i.test(fallback);

    return [{
      id: `name:${fallback.toLowerCase()}`,
      name: fallback,
      photoUrl: isKeynoteSpeaker ? '/images/speakers/dr-elsie-kauffman.jpg' : null,
      externalUrl: isKeynoteSpeaker ? 'https://www.linkedin.com/in/elsie-effah-kaufmann/' : null,
    }];
  }

  if (isOpeningRow(row)) {
    return [{
      id: 'website:moderator',
      name: 'Angela Akua Asante',
      role: 'Emcee',
      photoUrl: '/images/speakers/moderator.jpg',
      externalUrl: 'https://www.linkedin.com/in/angelaasante/',
    }];
  }

  if (isKeynoteRow(row)) {
    return [{
      id: 'website:keynote-elsie-kauffman',
      name: 'Dr Elsie Kauffman',
      photoUrl: '/images/speakers/dr-elsie-kauffman.jpg',
      externalUrl: 'https://www.linkedin.com/in/elsie-effah-kaufmann/',
    }];
  }

  return [];
}

function syncDayPartHeaders(list: HTMLOListElement): void {
  const slotElements = Array.from(list.children) as HTMLElement[];
  let lastPart: string | null = null;
  let hasFirstPart = false;

  for (const slotEl of slotElements) {
    slotEl.removeAttribute('data-part-start');
    slotEl.removeAttribute('data-first-part');
    if (slotEl.hidden) continue;

    const part = slotEl.getAttribute('data-part');

    if (part && part !== lastPart) {
      slotEl.setAttribute('data-part-start', part);
      if (!hasFirstPart) {
        slotEl.setAttribute('data-first-part', 'true');
        hasFirstPart = true;
      }
      lastPart = part;
    }
  }
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function slideProgrammeList(list: HTMLOListElement, direction: 1 | -1): void {
  if (prefersReducedMotion()) return;
  if (typeof list.animate !== 'function') return;

  const offset = direction > 0 ? 28 : -28;

  list.animate(
    [
      { opacity: 0.25, transform: `translate3d(${offset}px, 0, 0)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    {
      duration: 280,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  );
}

function positionFilterIndicator(
  filters: HTMLElement,
  indicator: HTMLElement,
  activeButton: HTMLButtonElement,
  animate: boolean,
): void {
  const left = activeButton.offsetLeft;
  const width = activeButton.offsetWidth;

  if (typeof left !== 'number' || typeof width !== 'number' || width <= 0) return;

  if (!animate || prefersReducedMotion()) {
    indicator.setAttribute('data-instant', 'true');
  } else {
    indicator.removeAttribute('data-instant');
  }

  indicator.style.transform = `translate3d(${left}px, 0, 0)`;
  indicator.style.width = `${width}px`;
  indicator.style.opacity = '1';

  if (animate && typeof filters.scrollTo === 'function' && filters.scrollWidth > filters.clientWidth) {
    const targetScroll = Math.max(0, left - (filters.clientWidth - width) / 2);

    filters.scrollTo({
      left: targetScroll,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }
}

function applyRoomFilter(list: HTMLOListElement, filter: RoomFilter): void {
  const slotElements = Array.from(list.children) as HTMLElement[];

  for (const slotEl of slotElements) {
    const sessions = Array.from(slotEl.querySelectorAll<HTMLElement>('[data-session-room]'));
    let visibleCount = 0;

    for (const session of sessions) {
      const room = (session.getAttribute('data-session-room') || 'main_hall') as ProgrammeRoom;
      const visible = matchesRoomFilter(room, filter);

      session.hidden = !visible;
      if (visible) visibleCount += 1;
    }

    slotEl.hidden = visibleCount === 0;
  }

  list.setAttribute('data-filtered', filter === 'all' ? 'false' : 'true');
  syncDayPartHeaders(list);
}

function syncStickyHeaderTop(root: HTMLElement): void {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;

  const navbar = document.querySelector<HTMLElement>('[data-site-navbar]');

  if (!navbar || typeof navbar.getBoundingClientRect !== 'function') return;

  const height = Math.round(navbar.getBoundingClientRect().height);

  if (height > 0) {
    root.style.setProperty('--programme-sticky-top', `${height}px`);
  }
}

function observeProgrammeSlotReveals(list: HTMLOListElement): () => void {
  const reducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (reducedMotion || typeof IntersectionObserver !== 'function' || typeof list.animate !== 'function') {
    return () => {};
  }

  const pending = new Set<HTMLElement>();
  const active = new Set<Animation>();

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;

      const element = entry.target as HTMLElement;

      observer.unobserve(element);
      if (!pending.delete(element) || document.hidden || element.hidden) continue;

      const animation = element.animate(
        [
          { opacity: 0, transform: 'translateY(14px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        {
          duration: 260,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        },
      );

      active.add(animation);
      animation.onfinish = () => active.delete(animation);
      animation.oncancel = () => active.delete(animation);
    }
  }, { threshold: 0, rootMargin: '0px 0px 24px 0px' });

  for (const child of Array.from(list.children)) {
    const item = child as HTMLElement;

    if (typeof item.getBoundingClientRect !== 'function') continue;
    if (item.getBoundingClientRect().top < window.innerHeight + 24) continue;

    pending.add(item);
    observer.observe(item);
  }

  return () => {
    observer.disconnect();
    pending.clear();
    active.forEach((animation) => animation.cancel());
    active.clear();
  };
}

const PROGRAMME_SESSION_CACHE_KEY = 'devcon26:programme:v1';
const PROGRAMME_SESSION_CACHE_TTL_MS = 10 * 60 * 1000;

function readCachedProgramme(): z.infer<typeof programmeSchema> | null {
  try {
    if (typeof window === 'undefined' || !('sessionStorage' in window)) return null;
    const raw = window.sessionStorage.getItem(PROGRAMME_SESSION_CACHE_KEY);

    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; payload?: unknown };

    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > PROGRAMME_SESSION_CACHE_TTL_MS) {
      return null;
    }

    const validated = programmeSchema.safeParse(parsed.payload);

    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

function writeCachedProgramme(payload: z.infer<typeof programmeSchema>): void {
  try {
    if (typeof window === 'undefined' || !('sessionStorage' in window)) return;
    window.sessionStorage.setItem(PROGRAMME_SESSION_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), payload }));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export async function initializeDevcon26Programme(root: HTMLElement | null, speakerRoot: HTMLElement | null): Promise<void> {
  if (!root) return;

  syncStickyHeaderTop(root);
  let activeSyncIndicator: (() => void) | null = null;

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('resize', () => {
      syncStickyHeaderTop(root);
      activeSyncIndicator?.();
    });
  }

  const status = root.querySelector<HTMLElement>('[data-programme-status]');
  const list = root.querySelector<HTMLOListElement>('[data-programme-list]');
  const rawFilters = root.querySelector<HTMLElement>('[data-programme-filters]');
  const filters = rawFilters && rawFilters !== list && rawFilters !== status ? rawFilters : null;
  const speakerStatus = speakerRoot?.querySelector<HTMLElement>('[data-speakers-status]');
  const speakerList = speakerRoot?.querySelector<HTMLElement>('[data-speakers-list]');

  if (!status || !list) return;

  let activeSpeakerNameSlots: SpeakerNameSlot[] = [];
  let activeSponsorRowSlots: SponsorRowSlot[] = [];
  let stopSlotReveals: () => void = () => {};

  if (typeof document.addEventListener === 'function') {
    document.addEventListener('devcon26:speakers-updated', () => {
      for (const slot of activeSpeakerNameSlots) {
        const currentName = slot.textWrap
          ? slot.textWrap.children[0]
          : (slot.person.children[1] ?? slot.person.lastElementChild);
        const nextName = createSpeakerNameElement(slot.speaker, true);

        if (!currentName) continue;

        if (currentName.tagName !== nextName.tagName || currentName.getAttribute('href') !== nextName.getAttribute('href')) {
          currentName.replaceWith(nextName);
        }
      }
    });

    document.addEventListener('devcon26:sponsors-updated', () => {
      const refreshedSponsors = parseProgrammeSponsors(root);

      for (const slot of activeSponsorRowSlots) {
        renderSessionSponsors(slot.session, slot.sponsorIds, refreshedSponsors, slot.isSpotlight);
      }
    });
  }

  const renderProgramme = (programme: z.infer<typeof programmeSchema>) => {
    const beforeRect = typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect() : null;
    const wasBelowProgramme = Boolean(beforeRect && beforeRect.top < 0 && (window.scrollY ?? 0) > 0);

    stopSlotReveals();
    activeSyncIndicator = null;
    const sponsorMap = parseProgrammeSponsors(root);
    const slots = groupRowsIntoSlots(programme.rows);
    const hasParallelRooms = programme.rows.some(
      (row) => row.room === 'room_2' || row.room === 'room_3' || row.room === 'main_hall_room_2',
    );
    const fragment = document.createDocumentFragment();
    const speakerNameSlots: SpeakerNameSlot[] = [];
    const sponsorRowSlots: SponsorRowSlot[] = [];

    for (const slot of slots) {
      const item = document.createElement('li');
      const rail = document.createElement('div');
      const time = document.createElement('span');
      const sessionsWrap = document.createElement('div');
      const isParallel = slot.rows.length > 1;
      const isBreakSlot = !isParallel && isBreakRow(slot.rows[0]);
      const part = resolveDayPart(slot.time);

      if (part) {
        item.setAttribute('data-part', part);
      }

      if (isBreakSlot) item.setAttribute('data-slot-kind', 'break');
      if (isParallel) item.setAttribute('data-slot-kind', 'parallel');

      rail.className = 'programme-rail';
      time.className = 'programme-time';
      time.textContent = slot.time;
      rail.append(time);

      if (isParallel) {
        const railNote = document.createElement('span');

        railNote.className = 'programme-rail-note programme-rail-parallel';
        railNote.textContent = `${slot.rows.length} parallel rooms`;
        rail.append(railNote);
      } else if (hasParallelRooms || slot.rows[0].room) {
        const singleRoom = resolveRoom(slot.rows[0]);
        const railRoom = document.createElement('span');

        railRoom.className = 'programme-rail-note';
        railRoom.textContent = ROOM_LABELS[singleRoom];
        rail.append(railRoom);
      }

      sessionsWrap.className = 'programme-slot-sessions';
      if (isParallel) {
        sessionsWrap.setAttribute('data-parallel', String(Math.min(slot.rows.length, 3)));
      }

      for (const row of slot.rows) {
        const session = document.createElement('article');
        const main = document.createElement('div');
        const room = resolveRoom(row);
        const resolvedSpeakers = rowSpeakers(row);
        const rowIsBreak = isBreakRow(row);
        const rowIsSpotlight = isSponsorSpotlightRow(row);
        const title = document.createElement('h4');

        session.className = 'programme-session';
        session.setAttribute('data-session-room', room);
        session.setAttribute('data-type', rowIsBreak ? 'break' : rowIsSpotlight ? 'sponsor_spotlight' : row.type);
        if (isKeynoteRow(row)) session.setAttribute('data-keynote', 'true');
        if (resolvedSpeakers.length > 0) session.setAttribute('data-has-speakers', 'true');

        main.className = 'programme-session-main';

        if (isParallel) {
          const roomLabel = document.createElement('span');
          const roomDot = document.createElement('span');
          const roomText = document.createElement('span');

          roomLabel.className = 'programme-track-label';
          roomLabel.setAttribute('data-room', room);
          roomDot.className = 'programme-room-dot';
          roomDot.setAttribute('aria-hidden', 'true');
          roomText.textContent = ROOM_LABELS[room];
          roomLabel.append(roomDot, roomText);
          main.append(roomLabel);
        }

        title.textContent = row.title;
        main.append(title);

        const descriptionText = row.description.trim();

        if (descriptionText) {
          const description = document.createElement('p');
          const isLongDescription = descriptionText.length > LONG_DESCRIPTION_THRESHOLD;

          description.className = isLongDescription ? 'programme-description is-clamped' : 'programme-description';
          description.textContent = descriptionText;
          main.append(description);

          if (isLongDescription) {
            const detailsId = `programme-desc-${row.id}`;
            const toggle = document.createElement('button');

            description.id = detailsId;
            toggle.type = 'button';
            toggle.className = 'programme-more';
            toggle.setAttribute('aria-expanded', 'false');
            toggle.setAttribute('aria-controls', detailsId);
            toggle.textContent = 'Read more';
            toggle.addEventListener('click', () => {
              const expanded = toggle.getAttribute('aria-expanded') === 'true';
              const next = !expanded;

              toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
              toggle.textContent = next ? 'Show less' : 'Read more';
              description.className = next ? 'programme-description' : 'programme-description is-clamped';
            });
            main.append(toggle);
          }
        }

        session.append(main);

        if (resolvedSpeakers.length) {
          const speakers = document.createElement('div');

          speakers.className = 'programme-speakers';

          for (const speaker of resolvedSpeakers) {
            const person = document.createElement('span');
            const isExcludedFromBioLink = isKeynoteRow(row)
              || speaker.id === 'website:moderator'
              || /elsie\s+kauffman/i.test(speaker.name);
            const name = createSpeakerNameElement(speaker, !isExcludedFromBioLink);

            person.className = 'programme-speaker';
            let textWrap: HTMLElement | null = null;

            if (speaker.role) {
              const roleEl = document.createElement('span');

              textWrap = document.createElement('span');
              textWrap.className = 'programme-speaker-text';
              roleEl.className = 'programme-speaker-role';
              roleEl.textContent = speaker.role;
              textWrap.append(name, roleEl);
              person.append(createSpeakerAvatar(speaker, 'sm'), textWrap);
            } else {
              person.append(createSpeakerAvatar(speaker, 'sm'), name);
            }
            if (!isExcludedFromBioLink && !speaker.externalUrl) speakerNameSlots.push({ person, textWrap, speaker });
            speakers.append(person);
          }

          session.append(speakers);
        }

        if (row.sponsorIds?.length || rowIsSpotlight) {
          const sponsorIds = row.sponsorIds?.length ? [...row.sponsorIds] : [];

          if (sponsorIds.length) {
            sponsorRowSlots.push({ session, sponsorIds, isSpotlight: rowIsSpotlight });
          }
          renderSessionSponsors(session, sponsorIds, sponsorMap, rowIsSpotlight);
        }

        sessionsWrap.append(session);
      }

      item.append(rail, sessionsWrap);
      fragment.append(item);
    }

    if (speakerList && speakerStatus) {
      const speakers = new Map<string, SpeakerEntry>();
      const keynoteSpeakerIds = new Set<string>();
      const seenNames = new Set<string>();

      for (const row of programme.rows) {
        const keynoteRow = isKeynoteRow(row);

        for (const speaker of rowSpeakers(row)) {
          const normalizedName = speaker.name.trim().toLowerCase();

          if (keynoteRow) keynoteSpeakerIds.add(speaker.id);
          if (speaker.id.startsWith('name:')) {
            if (seenNames.has(normalizedName)) continue;
          } else if (speakers.has(speaker.id)) {
            continue;
          }

          speakers.set(speaker.id, speaker);
          seenNames.add(normalizedName);
        }
      }

      const speakerFragment = document.createDocumentFragment();

      for (const speaker of speakers.values()) {
        const item = document.createElement('li');
        const name = document.createElement('span');

        if (keynoteSpeakerIds.has(speaker.id)) item.setAttribute('data-keynote-speaker', 'true');
        name.className = 'speaker-name';
        name.textContent = speaker.name;
        item.append(createSpeakerAvatar(speaker, 'lg'), name);
        speakerFragment.append(item);
      }

      speakerList.replaceChildren(speakerFragment);
      speakerStatus.hidden = speakers.size > 0;
      speakerStatus.textContent = speakers.size ? '' : 'Speakers will be announced here soon.';
    }

    activeSpeakerNameSlots = speakerNameSlots;
    activeSponsorRowSlots = sponsorRowSlots;

    list.replaceChildren(fragment);
    root.setAttribute('data-programme-settled', 'true');
    syncDayPartHeaders(list);
    stopSlotReveals = observeProgrammeSlotReveals(list);

    if (filters) {
      if (hasParallelRooms) {
        const options: Array<{ key: RoomFilter; label: string }> = [
          { key: 'all', label: 'All rooms' },
          { key: 'main_hall', label: 'Main Hall' },
          { key: 'room_2', label: 'Room 2' },
          { key: 'room_3', label: 'Room 3' },
        ];
        const filterFragment = document.createDocumentFragment();
        const filterButtons: HTMLButtonElement[] = [];
        const indicator = document.createElement('span');
        let activeIndex = 0;

        indicator.className = 'programme-filter-indicator';
        indicator.setAttribute('aria-hidden', 'true');

        for (let index = 0; index < options.length; index += 1) {
          const option = options[index];
          const button = document.createElement('button');

          button.type = 'button';
          button.className = index === 0 ? 'programme-filter is-active' : 'programme-filter';
          button.textContent = option.label;
          button.setAttribute('data-room-filter', option.key);
          button.setAttribute('aria-pressed', index === 0 ? 'true' : 'false');
          button.addEventListener('click', () => {
            if (index === activeIndex) return;

            const direction: 1 | -1 = index > activeIndex ? 1 : -1;

            activeIndex = index;
            for (let siblingIndex = 0; siblingIndex < filterButtons.length; siblingIndex += 1) {
              const sibling = filterButtons[siblingIndex];
              const isCurrent = siblingIndex === index;

              sibling.className = isCurrent ? 'programme-filter is-active' : 'programme-filter';
              sibling.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
            }

            stopSlotReveals();
            positionFilterIndicator(filters, indicator, button, true);
            applyRoomFilter(list, option.key);
            list.setAttribute('data-slide-dir', direction > 0 ? 'next' : 'prev');
            slideProgrammeList(list, direction);
          });
          filterButtons.push(button);
          filterFragment.append(button);
        }

        filterFragment.append(indicator);
        filters.replaceChildren(filterFragment);
        filters.hidden = false;

        const syncIndicator = () => {
          const currentButton = filterButtons[activeIndex];

          if (currentButton) positionFilterIndicator(filters, indicator, currentButton, false);
        };

        activeSyncIndicator = syncIndicator;
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(syncIndicator);
        }
        if (typeof document.fonts?.ready?.then === 'function') {
          document.fonts.ready.then(syncIndicator);
        }
      } else {
        filters.replaceChildren();
        filters.hidden = true;
      }
    }

    status.hidden = programme.rows.length > 0;
    status.textContent = programme.rows.length ? '' : 'The programme will be announced here soon.';

    if (wasBelowProgramme && beforeRect && typeof root.getBoundingClientRect === 'function' && typeof window.scrollBy === 'function') {
      const heightDelta = root.getBoundingClientRect().height - beforeRect.height;

      if (Math.abs(heightDelta) > 1) {
        window.scrollBy({ top: heightDelta, behavior: 'instant' as ScrollBehavior });
      }
    }
  };

  const cachedProgramme = readCachedProgramme();
  let renderedFingerprint = cachedProgramme ? JSON.stringify(cachedProgramme.rows) : null;

  if (cachedProgramme) {
    renderProgramme(cachedProgramme);
  } else {
    status.hidden = false;
    status.textContent = 'Loading the programme…';
    if (speakerStatus) {
      speakerStatus.hidden = false;
      speakerStatus.textContent = 'Loading speakers…';
    }
  }

  root.setAttribute('aria-busy', 'true');
  speakerRoot?.setAttribute('aria-busy', 'true');

  try {
    const configuredOrigin = import.meta.env.PUBLIC_DEVCON26_API_ORIGIN?.trim() || 'https://em.devcongress.org';
    const origin = new URL(configuredOrigin);

    if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname))) {
      throw new Error('Invalid API origin');
    }

    const isWebsitePreview = /^https:\/\/[a-z0-9-]+-devcongress-website\.admins-a7d\.workers\.dev$/.test(window.location.origin);
    const isLocalHost = ['localhost', '127.0.0.1'].includes(window.location.hostname ?? '');
    const useLocalRelay = Boolean(import.meta.env?.DEV) || isLocalHost || isWebsitePreview;
    const endpoint = useLocalRelay && origin.origin === 'https://em.devcongress.org'
      ? new URL('/__public/devcon26/programme', window.location.origin)
      : new URL('/api/public/annual-conference/2026/programme', origin.origin);
    const response = await fetch(endpoint, {
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });

    if (!response.ok) throw new Error('Programme unavailable');

    const programme = programmeSchema.parse(await response.json());
    const nextFingerprint = JSON.stringify(programme.rows);

    writeCachedProgramme(programme);
    if (nextFingerprint !== renderedFingerprint) {
      renderedFingerprint = nextFingerprint;
      renderProgramme(programme);
    }
  } catch {
    if (renderedFingerprint === null) {
      status.textContent = 'The programme could not be loaded. Please try again later.';
      if (speakerStatus) speakerStatus.textContent = 'Speakers could not be loaded. Please try again later.';
    }
  } finally {
    root.setAttribute('data-programme-settled', 'true');
    root.setAttribute('aria-busy', 'false');
    speakerRoot?.setAttribute('aria-busy', 'false');
  }
}
