import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const astroRequire = createRequire(require.resolve('astro/package.json'));
const { build } = astroRequire('esbuild');
const bundle = await build({
  entryPoints: [new URL('../src/lib/devcon26-programme.ts', import.meta.url).pathname],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  write: false,
  define: { 'import.meta.env.PUBLIC_DEVCON26_API_ORIGIN': '"https://em.devcongress.org"' },
});

class Element {
  constructor(tag) {
    this.tag = tag;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.textContent = '';
    this.hidden = false;
    this.className = '';
    this.style = {};
    this.offsetLeft = 0;
    this.offsetWidth = 80;
  }

  append(...children) {
    for (const child of children) {
      if (child.tag === 'fragment') {
        for (const nested of child.children) {
          nested.parent = this;
          this.children.push(nested);
        }
      } else {
        child.parent = this;
        this.children.push(child);
      }
    }
  }

  replaceWith(replacement) {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);

    if (index >= 0) {
      replacement.parent = this.parent;
      this.parent.children[index] = replacement;
    }
  }

  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }

  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }

  getAttribute(key) {
    return this.attributes[key] ?? null;
  }

  removeAttribute(key) {
    delete this.attributes[key];
  }

  querySelector(selector) {
    if (selector.includes('status')) return this.status;
    if (selector.includes('filters')) return this.filters ?? null;

    return this.list;
  }

  querySelectorAll(selector) {
    const matches = [];
    const attrMatch = selector.match(/^\[([^\]]+)\]$/);
    const visit = (node) => {
      for (const child of node.children) {
        if (attrMatch && child.attributes?.[attrMatch[1]] !== undefined) {
          matches.push(child);
        }
        visit(child);
      }
    };

    visit(this);

    return matches;
  }

  addEventListener(name, callback) {
    this.listeners[name] = callback;
    if (name === 'error') this.onError = callback;
  }

  click() {
    this.listeners.click?.();
  }

  remove() {
    this.removed = true;
  }
}

function createRoot(withFilters = false) {
  const root = new Element('root');

  root.status = new Element('status');
  root.list = new Element('list');
  if (withFilters) root.filters = new Element('filters');

  return root;
}

const data = {
  year: 2026,
  rows: [
    {
      id: 'panel',
      slotId: 'slot-1',
      room: 'main_hall',
      time: '9:00',
      title: '<b>Talk</b>',
      description: 'Overview '.repeat(24).trim(),
      type: 'panel',
      speakers: [
        { id: 'ada', name: 'Ada', photoUrl: 'https://example.org/ada.png' },
        { id: 'ben-1', name: 'Ben', photoUrl: null },
        { id: 'ben-2', name: 'Ben', photoUrl: null },
        { id: 'ada', name: 'Ada Variant', photoUrl: null },
      ],
    },
    {
      id: 'parallel-room-2',
      slotId: 'slot-1',
      room: 'room_2',
      time: '9:00',
      speaker: 'Samuel Agbenyo',
      title: 'Expo in Practice',
      description: '',
      type: 'talk',
      speakers: [],
    },
    {
      id: 'break',
      slotId: 'slot-2',
      room: 'all_rooms',
      time: '10:00',
      title: 'Break',
      description: '',
      type: 'break',
      speakers: [],
      sponsorIds: ['paystack', 'no-url', 'bad-logo'],
    },
  ],
};

let response = { ok: true, json: async () => data };
let request;
const module = { exports: {} };

vm.runInNewContext(bundle.outputFiles[0].text, {
  module,
  exports: module.exports,
  URL,
  AbortSignal,
  window: { location: { origin: 'https://devcongress.org' } },
  document: {
    createElement: tag => new Element(tag),
    createDocumentFragment: () => new Element('fragment'),
  },
  fetch: async (url, options) => {
    request = { url, options };

    return response;
  },
});

const { initializeDevcon26Programme } = module.exports;
const programme = createRoot(true);
const speakers = createRoot();

programme.setAttribute('data-programme-sponsors', JSON.stringify([
  { id: 'paystack', name: 'Paystack', logo: '/images/paystack.svg', url: 'https://paystack.com', backgroundColor: null },
  { id: 'no-url', name: 'Local Partner', logo: '/images/local.svg', url: null },
  { id: 'bad-logo', name: 'Bad Logo', logo: '//evil.example/logo.svg', url: 'https://evil.example' },
]));

await initializeDevcon26Programme(programme, speakers);

const slots = programme.list.children;
const slotOneSessions = slots[0].children[1].children;
const directory = speakers.list.children;

assert.equal(slots.length, 2);
assert.equal(slots[0].getAttribute('data-part-start'), 'Morning');
assert.equal(slots[0].children[0].children[0].textContent, '9:00');
assert.equal(slots[0].children[0].children[1].textContent, '2 parallel rooms');
assert.equal(slotOneSessions.length, 2);

const firstSessionMain = slotOneSessions[0].children[0];
const firstSessionSpeakers = slotOneSessions[0].children[1];
assert.equal(firstSessionMain.children[0].children[1].textContent, 'Main Hall');
assert.equal(firstSessionMain.children[1].textContent, '<b>Talk</b>');
assert.equal(firstSessionMain.children[2].className, 'programme-description is-clamped');
assert.equal(firstSessionMain.children[3].getAttribute('aria-expanded'), 'false');
firstSessionMain.children[3].click();
assert.equal(firstSessionMain.children[3].getAttribute('aria-expanded'), 'true');
assert.equal(firstSessionMain.children[2].className, 'programme-description');
assert.equal(firstSessionSpeakers.children.length, 4);
// Ada has a real image; Ben gets an initials placeholder
assert.equal(firstSessionSpeakers.children[0].children[0].children[0].tag, 'img');
assert.equal(firstSessionSpeakers.children[1].children[0].children[0].textContent, 'BE');

const secondSessionMain = slotOneSessions[1].children[0];
const secondSessionSpeakers = slotOneSessions[1].children[1];
assert.equal(secondSessionMain.children[0].children[1].textContent, 'Room 2');
assert.equal(secondSessionSpeakers.children[0].children[0].children[0].textContent, 'SA');
assert.equal(secondSessionSpeakers.children[0].children[1].textContent, 'Samuel Agbenyo');

assert.equal(slots[1].getAttribute('data-slot-kind'), 'break');
assert.equal(slots[1].children[0].children[1].textContent, 'All rooms');
const breakSession = slots[1].children[1].children[0];
const sponsorsWrap = breakSession.children[1];

assert.equal(breakSession.getAttribute('data-has-sponsors'), 'true');
assert.equal(sponsorsWrap.className, 'programme-row-sponsors');
assert.equal(sponsorsWrap.children.length, 3);
assert.equal(sponsorsWrap.children[1].tag, 'a');
assert.equal(sponsorsWrap.children[1].href, 'https://paystack.com/');
assert.equal(sponsorsWrap.children[1].children[0].src, '/images/paystack.svg');
assert.equal(sponsorsWrap.children[2].tag, 'span');
assert.equal(sponsorsWrap.children[2].children[0].src, '/images/local.svg');
assert.deepEqual(directory.map(item => item.children.at(-1).textContent), ['Ada', 'Ben', 'Ben', 'Samuel Agbenyo']);
assert.equal(request.url.href, 'https://em.devcongress.org/api/public/annual-conference/2026/programme');
assert.equal(request.options.credentials, 'omit');
assert.equal(request.options.cache, 'no-store');
assert.equal(programme.status.hidden, true);
assert.equal(programme.attributes['aria-busy'], 'false');
assert.equal(programme.filters.hidden, false);
const filterButtons = programme.filters.children.filter(child => child.tag === 'button');
const filterIndicator = programme.filters.children.find(child => child.className === 'programme-filter-indicator');
assert.equal(filterButtons.length, 4);
assert.ok(filterIndicator);

// Filter to Room 2 (moving right -> next): Main Hall session hides, Room 2 and All rooms remain visible, chapter header persists
filterButtons[2].click();
assert.equal(slotOneSessions[0].hidden, true);
assert.equal(slotOneSessions[1].hidden, false);
assert.equal(slots[0].hidden, false);
assert.equal(slots[0].getAttribute('data-part-start'), 'Morning');
assert.equal(slots[1].hidden, false);
assert.equal(programme.list.getAttribute('data-slide-dir'), 'next');

// Filter back to All rooms (moving left -> prev)
filterButtons[0].click();
assert.equal(slotOneSessions[0].hidden, false);
assert.equal(programme.list.getAttribute('data-slide-dir'), 'prev');

// Broken speaker image falls back to initials placeholder
const adaAvatarFrame = directory[0].children[0];
adaAvatarFrame.children[0].onError();
assert.equal(adaAvatarFrame.children[0].removed, true);
assert.equal(adaAvatarFrame.children.at(-1).textContent, 'AD');
assert.equal(directory[0].children[1].textContent, 'Ada');

response = {
  ok: true,
  json: async () => ({
    year: 2026,
    rows: [
      {
        id: 'opening',
        time: '9:00–9:10 AM',
        title: 'Opening and Welcome Remarks',
        description: '',
        type: 'talk',
        speakers: [],
      },
      {
        id: 'keynote',
        time: '9:10–9:35 AM',
        title: 'Keynote Address — Dr Elsie Kauffman',
        description: '',
        type: 'talk',
        speakers: [],
      },
    ],
  }),
};
const specialProgramme = createRoot();
const specialSpeakers = createRoot();

await initializeDevcon26Programme(specialProgramme, specialSpeakers);
const openingSession = specialProgramme.list.children[0].children[1].children[0];
const keynoteSession = specialProgramme.list.children[1].children[1].children[0];

assert.equal(openingSession.children[1].children[0].children[0].children[0].src, '/images/speakers/moderator.jpg');
assert.equal(openingSession.children[1].children[0].children[1].children[0].tag, 'a');
assert.equal(openingSession.children[1].children[0].children[1].children[0].href, 'https://www.linkedin.com/in/angelaasante/');
assert.equal(openingSession.children[1].children[0].children[1].children[0].textContent, 'Angela Akua Asante');
assert.equal(openingSession.children[1].children[0].children[1].children[1].textContent, 'Moderator');
assert.equal(keynoteSession.attributes['data-keynote'], 'true');
assert.equal(keynoteSession.children[1].children[0].children[0].children[0].src, '/images/speakers/dr-elsie-kauffman.jpg');
assert.equal(keynoteSession.children[1].children[0].children[1].tag, 'a');
assert.equal(keynoteSession.children[1].children[0].children[1].href, 'https://www.linkedin.com/in/elsie-effah-kaufmann/');
assert.equal(specialSpeakers.list.children[0].children[1].textContent, 'Angela Akua Asante');
assert.equal(specialSpeakers.list.children[1].attributes['data-keynote-speaker'], 'true');
assert.equal(specialSpeakers.list.children[1].children[1].textContent, 'Dr Elsie Kauffman');

response = { ok: true, json: async () => ({ year: 2026, rows: [] }) };
const emptyProgramme = createRoot(true);
const emptySpeakers = createRoot();

await initializeDevcon26Programme(emptyProgramme, emptySpeakers);
assert.match(emptyProgramme.status.textContent, /announced/);
assert.match(emptySpeakers.status.textContent, /announced/);
assert.equal(emptyProgramme.filters.hidden, true);

for (const failedResponse of [
  { ok: false },
  { ok: true, json: async () => ({ year: 2026, rows: 'bad' }) },
]) {
  response = failedResponse;
  const failedProgramme = createRoot();
  const failedSpeakers = createRoot();

  await initializeDevcon26Programme(failedProgramme, failedSpeakers);
  assert.match(failedProgramme.status.textContent, /could not be loaded/);
  assert.match(failedSpeakers.status.textContent, /could not be loaded/);
}

const previewModule = { exports: {} };
let previewRequest;

vm.runInNewContext(bundle.outputFiles[0].text, {
  module: previewModule,
  exports: previewModule.exports,
  URL,
  AbortSignal,
  window: { location: { origin: 'https://feature-devcon26-live-programme-devcongress-website.admins-a7d.workers.dev' } },
  document: { createElement: tag => new Element(tag), createDocumentFragment: () => new Element('fragment') },
  fetch: async url => {
    previewRequest = url;

    return { ok: true, json: async () => ({ year: 2026, rows: [] }) };
  },
});

await previewModule.exports.initializeDevcon26Programme(createRoot(), createRoot());
assert.equal(previewRequest.href, 'https://feature-devcon26-live-programme-devcongress-website.admins-a7d.workers.dev/__public/devcon26/programme');

// Bio links: regular speakers present in #speakers link to their bio spread; Moderator, Keynote, and missing speakers stay plain spans
const bioLinkModule = { exports: {} };
let scrolledTarget = null;
let speakersUpdatedListener = null;
let speakersSectionReady = false;
const edemSpread = new Element('article');
edemSpread.setAttribute('data-speaker-spread', '');
edemSpread.setAttribute('data-speaker-id', 'edem-1');
edemSpread.classList = { remove: () => {} };
edemSpread.scrollIntoView = (opts) => { scrolledTarget = opts; };
const edemBio = new Element('div');
edemBio.id = 'speaker-bio-edem-1';
edemSpread.querySelector = (selector) => (selector.includes('speaker-bio') ? edemBio : null);
const speakersSectionMock = {
  querySelectorAll: () => (speakersSectionReady ? [edemSpread] : []),
};

vm.runInNewContext(bundle.outputFiles[0].text, {
  module: bioLinkModule,
  exports: bioLinkModule.exports,
  URL,
  AbortSignal,
  window: { location: { origin: 'https://devcongress.org' } },
  document: {
    createElement: tag => new Element(tag),
    createDocumentFragment: () => new Element('fragment'),
    querySelector: (selector) => (selector === '[data-devcon26-speakers]' ? speakersSectionMock : null),
    addEventListener: (event, cb) => {
      if (event === 'devcon26:speakers-updated') speakersUpdatedListener = cb;
    },
  },
  fetch: async () => ({
    ok: true,
    json: async () => ({
      year: 2026,
      rows: [
        { id: 'open', time: '9:00 AM', title: 'Opening Remarks', description: '', type: 'talk', speakers: [] },
        { id: 'key', time: '9:10 AM', title: 'Keynote Address', description: '', type: 'keynote', speakers: [{ id: 'elsie', name: 'Dr Elsie Kauffman', photoUrl: null }] },
        { id: 't1', time: '9:40 AM', title: 'Architecture', description: '', type: 'talk', speakers: [{ id: 'edem-1', name: 'Edem Kumodzi', photoUrl: 'https://em.devcongress.org/api/public/annual-conference/2026/programme/speakers/11162211-8cc4-4329-bcbd-14cb339f1b05/photo?v=AbCdEfGhIjKlMnOp' }, { id: 'other', name: 'Other Speaker', photoUrl: null }] },
        {
          id: 'panel-1',
          time: '2:00 PM',
          title: 'Panel Discussion',
          description: 'Building resilient teams',
          type: 'panel',
          speakers: [
            {
              id: 'custom-mod',
              name: 'Kofi Mensah',
              photoUrl: 'https://em.devcongress.org/api/public/annual-conference/2026/programme/speakers/dddddddd-dddd-4ddd-8ddd-dddddddddddd/photo?v=1234567890abcdef',
              role: 'Moderator',
              externalUrl: 'https://www.linkedin.com/in/kofimensah/',
            },
            {
              id: 'edem-1',
              name: 'Edem Kumodzi',
              photoUrl: null,
              role: 'Panelist',
            },
          ],
        },
      ],
    }),
  }),
});

const bioLinkProgramme = createRoot();
await bioLinkModule.exports.initializeDevcon26Programme(bioLinkProgramme, createRoot());
speakersSectionReady = true;
speakersUpdatedListener?.();
const bioSlots = bioLinkProgramme.list.children;
const modNameEl = bioSlots[0].children[1].children[0].children[1].children[0].children[1];
const keynoteNameEl = bioSlots[1].children[1].children[0].children[1].children[0].children[1];
const edemNameEl = bioSlots[2].children[1].children[0].children[1].children[0].children[1];
const otherNameEl = bioSlots[2].children[1].children[0].children[1].children[1].children[1];
const panelSpeakersEl = bioSlots[3].children[1].children[0].children[1];
const panelModWrap = panelSpeakersEl.children[0].children[1];
const panelPanelistWrap = panelSpeakersEl.children[1].children[1];

assert.equal(modNameEl.children[0].tag, 'a');
assert.equal(modNameEl.children[0].href, 'https://www.linkedin.com/in/angelaasante/');
assert.equal(modNameEl.children[0].textContent, 'Angela Akua Asante');
assert.equal(modNameEl.children[1].textContent, 'Moderator');
assert.equal(keynoteNameEl.tag, 'a');
assert.equal(keynoteNameEl.href, 'https://www.linkedin.com/in/elsie-effah-kaufmann/');
assert.equal(edemNameEl.tag, 'a');
assert.equal(edemNameEl.href, '#speaker-bio-edem-1');
assert.equal(otherNameEl.tag, 'span');
assert.equal(panelModWrap.children[0].tag, 'a');
assert.equal(panelModWrap.children[0].href, 'https://www.linkedin.com/in/kofimensah/');
assert.equal(panelModWrap.children[0].textContent, 'Kofi Mensah');
assert.equal(panelModWrap.children[1].textContent, 'Moderator');
assert.equal(
  panelSpeakersEl.children[0].children[0].children[0].src,
  '/devcon26/api/programme/speakers/dddddddd-dddd-4ddd-8ddd-dddddddddddd/photo?v=1234567890abcdef',
);
assert.equal(panelPanelistWrap.children[0].tag, 'a');
assert.equal(panelPanelistWrap.children[0].href, '#speaker-bio-edem-1');
assert.equal(panelPanelistWrap.children[0].textContent, 'Edem Kumodzi');
assert.equal(panelPanelistWrap.children[1].textContent, 'Panelist');
edemNameEl.click();
assert.equal(scrolledTarget?.behavior, 'smooth');
assert.equal(scrolledTarget?.block, 'center');
const edemAvatarImg = bioSlots[2].children[1].children[0].children[1].children[0].children[0].children[0];
assert.equal(edemAvatarImg.tag, 'img');
assert.equal(edemAvatarImg.src, '/devcon26/api/programme/speakers/11162211-8cc4-4329-bcbd-14cb339f1b05/photo?v=AbCdEfGhIjKlMnOp');

console.log('PASS programme: slot grouping, room filtering, speaker fallback, safe text, broken photos, empty and failure states.');
