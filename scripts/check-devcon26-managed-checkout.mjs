import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const astroRequire = createRequire(require.resolve('astro/package.json'));
const { build } = astroRequire('esbuild');
const path = '/api/public/annual-conference/2026/checkout/managed';
const apiOrigin = 'https://em.devcongress.org';
const capability = 'a'.repeat(64);
const verifier = 'v'.repeat(43);

async function bundle(entry) {
  const result = await build({ entryPoints: [entry], bundle: true, format: 'cjs', platform: 'browser', write: false });

  return result.outputFiles[0].text;
}

const [checkoutCode, confirmationCode, accessCode] = await Promise.all([
  bundle('src/lib/devcon26-flexible-checkout.ts'),
  bundle('src/lib/devcon26-payment-confirmation.ts'),
  bundle('src/lib/devcon26-flexible-ticket-access.ts'),
]);

class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName;
    this.dataset = {};
    this.children = [];
    this.selectors = new Map();
    this.listeners = new Map();
    this.attributes = new Map();
    this.disabled = false;
    this.hidden = false;
    this.value = '';
    this.textContent = '';
    this.firstChild = { textContent: '' };
  }

  querySelector(selector) {
    if (!this.selectors.has(selector)) this.selectors.set(selector, new Element());

    return this.selectors.get(selector);
  }

  querySelectorAll(selector) {
    if (this.selectors.has(selector)) return this.selectors.get(selector);
    if (selector.startsWith('input')) {
      return this.children.flatMap((child) => child.tagName === 'input' ? [child] : child.querySelectorAll(selector));
    }

    return [];
  }

  addEventListener(name, callback) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), callback]);
  }

  async fire(name, event = {}) {
    for (const callback of this.listeners.get(name) ?? []) {
      await callback({ preventDefault() {}, ...event });
    }
  }

  append(...children) {
    this.children.push(...children.flatMap((child) => child.tagName === 'fragment' ? child.children : [child]));
  }

  appendChild(child) {
    this.children.push(child);

    return child;
  }

  replaceChildren(...children) {
    this.children = [];
    this.append(...children);
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  setCustomValidity(message) {
    this.validityMessage = message;
  }

  checkValidity() {
    if (this.disabled) return true;
    if (this.validityMessage || (this.required && !this.value.trim())) return false;
    if (this.type === 'number' && (Number(this.value) < Number(this.min) || Number(this.value) > Number(this.max))) return false;

    return this.type !== 'email' || this.value.includes('@');
  }

  reportValidity() {
    return this.checkValidity();
  }

  focus() {}
  scrollIntoView() {}
}

function catalog(mode = 'test', version = 1) {
  return {
    mode, settings_version: version, currency: 'GHS', payment_providers: [{ key: 'paystack' }],
    flexible_checkout: {
      mode, unit_amount_minor: 15000, max_per_payment: 20,
      fee_rate_basis_points: 195, fee_policy: 'buyer_pays_processing', fee_rounding: 'ceil_minor',
    },
  };
}

function initialized(mode = 'test') {
  return {
    mode, reference: 'devcon26-managed-' + mode + '-' + 'b'.repeat(32), currency: 'GHS', quantity: 1,
    ticket_amount_minor: 15000, processing_fee_minor: 299, amount_minor: 15299,
    checkout_grant: 'scoped-grant', checkout_verifier: verifier,
    authorization_url: 'https://checkout.paystack.com/fixture',
  };
}

function response(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function checkoutFixture(handler) {
  const page = new Element();
  const windowEvents = new Element();
  const assigned = [];
  const requests = [];
  const storage = new Map();
  const steps = [new Element(), new Element(), new Element()];
  const links = [new Element(), new Element(), new Element()];
  const next = [new Element(), new Element()];
  const back = [new Element(), new Element()];
  const form = page.querySelector('[data-live-form]');
  const name = page.querySelector('[data-name]');
  const email = page.querySelector('[data-email]');
  const quantity = page.querySelector('[data-quantity]');
  let challenge = 'human-check';
  let resetCount = 0;

  page.dataset.apiOrigin = apiOrigin;
  page.selectors.set('[data-checkout-step]', steps);
  page.selectors.set('[data-step-link]', links);
  page.selectors.set('[data-step-next]', next);
  page.selectors.set('[data-step-back]', back);
  page.selectors.set('[data-step-next], [data-step-back]', [...next, ...back]);
  page.selectors.set('.mobile-progress-track i', [new Element(), new Element(), new Element()]);
  steps[0].selectors.set('input:not([type="hidden"])', []);
  steps[1].selectors.set('input:not([type="hidden"])', [name, email]);
  name.value = 'Ada Buyer';
  name.required = true;
  email.value = 'ada@example.test';
  email.required = true;
  email.type = 'email';
  quantity.type = 'number';
  quantity.min = '1';
  quantity.value = '1';
  const module = { exports: {} };
  const document = {
    activeElement: null,
    createElement: (tag) => new Element(tag),
    createDocumentFragment: () => new Element('fragment'),
    querySelector: () => new Element(),
  };

  vm.runInNewContext(checkoutCode, {
    module, document, URL, URLSearchParams, AbortController, crypto: { randomUUID },
    console: { warn() {} },
    FormData: class { get() { return challenge; } },
    sessionStorage: { setItem: (key, value) => storage.set(key, value), getItem: (key) => storage.get(key) ?? null },
    window: {
      setTimeout, clearTimeout,
      matchMedia: (query) => ({ matches: query.includes('reduced-motion'), addEventListener() {} }),
      addEventListener: (name, callback) => windowEvents.addEventListener(name, callback),
      location: { assign: (url) => assigned.push(url) },
      turnstile: { render() {}, reset() { resetCount += 1; } },
    },
    fetch: async (url, options) => {
      const request = { url: String(url), body: options.body ? JSON.parse(options.body) : null, options };

      requests.push(request);

      return handler(request, requests);
    },
  });
  module.exports.initializeFlexibleCheckout(page);

  return {
    page, form, steps, next, requests, assigned, storage, windowEvents,
    clearChallenge() { challenge = ''; },
    resets: () => resetCount,
    async review() {
      await next[0].fire('click');
      await next[1].fire('click');
    },
  };
}

// Referral quotes are live-only and initialization uses the quoted amount and named attendees.
for (const free of [false, true]) {
  let attempts = 0;
  const quoted = {
    quantity: 2, discount_percent: free ? 100 : 50, base_amount_minor: 30000,
    discount_amount_minor: free ? 30000 : 15000, ticket_amount_minor: free ? 0 : 15000,
    processing_fee_minor: free ? 0 : 299, amount_minor: free ? 0 : 15299, currency: 'GHS',
  };
  const fixture = checkoutFixture((request) => {
    if (!request.body) return response({ ...catalog('live', 7), accepts_coupon: true });
    if (request.url.endsWith('/coupon/quote')) return response(quoted);
    attempts += 1;
    if (attempts === 1) return response({}, 503);
    return response(free ? { outcome: 'issued', mode: 'live', quantity: 2, currency: 'GHS', ticket_amount_minor: 0, processing_fee_minor: 0, amount_minor: 0 }
      : { ...initialized('live'), quantity: 2 });
  });
  await tick();
  assert.equal(fixture.page.querySelector('[data-coupon-section]').hidden, false);
  assert.equal(fixture.page.querySelector('[data-coupon-panel]').hidden, true);
  assert.equal(fixture.page.querySelector('[data-coupon-toggle]').hidden, false);
  await fixture.page.querySelector('[data-coupon-toggle]').fire('click');
  assert.equal(fixture.page.querySelector('[data-coupon-panel]').hidden, false);
  assert.equal(fixture.page.querySelector('[data-coupon-toggle]').hidden, true);
  await fixture.page.querySelector('[data-coupon-cancel]').fire('click');
  assert.equal(fixture.page.querySelector('[data-coupon-panel]').hidden, true);
  assert.equal(fixture.page.querySelector('[data-coupon-toggle]').hidden, false);
  await fixture.page.querySelector('[data-coupon-toggle]').fire('click');
  const code = fixture.page.querySelector('[data-coupon-code]');
  code.value = 'ABCDEF-123456';
  await fixture.page.querySelector('[data-coupon-apply]').fire('click');
  assert.equal(fixture.page.querySelector('[data-total]').textContent, free ? 'GHS 0.00' : 'GHS 152.99');
  const groups = fixture.page.querySelector('[data-allocation-list]').children;
  for (let index = 0; index < groups.length; index += 1) {
    const fields = groups[index].children;
    fields[1].value = 'Attendee ' + index;
    fields[2].value = 'attendee' + index + '@example.test';
    await fields[1].fire('input');
    await fields[2].fire('input');
  }
  await groups[0].children[3].fire('click');
  assert.equal(fixture.page.querySelector('[data-name]').value, 'Attendee 0');
  assert.equal(fixture.page.querySelector('[data-email]').value, 'attendee0@example.test');
  groups[1].children[2].value = 'attendee0@example.test';
  await groups[1].children[2].fire('input');
  await fixture.next[0].fire('click');
  assert.match(fixture.page.querySelector('[data-coupon-status]').textContent, /different valid email/);
  assert.equal(fixture.requests.filter((request) => request.url.endsWith('/initialize')).length, 0);
  groups[1].children[2].value = 'attendee1@example.test';
  await groups[1].children[2].fire('input');
  await fixture.review();
  await fixture.form.fire('submit');
  await fixture.form.fire('submit');
  const initializations = fixture.requests.filter((request) => request.url.endsWith('/initialize'));
  assert.equal(initializations.length, 2);
  assert.equal(initializations[0].body.checkout_request_key, initializations[1].body.checkout_request_key);
  assert.equal(initializations[1].body.coupon_code, code.value);
  assert.equal(initializations[1].body.attendees.length, 2);
  assert.equal('cart' in initializations[1].body, false);
  assert.equal(fixture.assigned.length, free ? 0 : 1);
  if (free) assert.equal(fixture.page.querySelector('[data-coupon-confirmation]').hidden, false);
  assert.ok(!JSON.stringify([...fixture.storage]).includes(code.value));
}

let releaseQuote;
const delayedQuote = new Promise((resolve) => { releaseQuote = resolve; });
const staleQuote = checkoutFixture((request) => request.body ? delayedQuote : response({ ...catalog('live'), accepts_coupon: true }));
await tick();
const staleCode = staleQuote.page.querySelector('[data-coupon-code]');
staleCode.value = 'first-code';
const pendingQuote = staleQuote.page.querySelector('[data-coupon-apply]').fire('click');
staleCode.value = 'changed-code';
await staleCode.fire('input');
releaseQuote(response({ quantity: 1, discount_percent: 100, base_amount_minor: 15000, discount_amount_minor: 15000, ticket_amount_minor: 0, processing_fee_minor: 0, amount_minor: 0, currency: 'GHS' }));
await pendingQuote;
assert.equal(staleQuote.page.querySelector('[data-discount-row]').hidden, true, 'A stale quote must not be applied');
assert.equal(staleQuote.page.querySelector('[data-quantity]').disabled, false);

const removedCoupon = checkoutFixture((request) => request.body
  ? response({ quantity: 1, discount_percent: 100, base_amount_minor: 15000, discount_amount_minor: 15000, ticket_amount_minor: 0, processing_fee_minor: 0, amount_minor: 0, currency: 'GHS' })
  : response({ ...catalog('live'), accepts_coupon: true }));
await tick();
removedCoupon.page.querySelector('[data-coupon-code]').value = 'example';
await removedCoupon.page.querySelector('[data-coupon-apply]').fire('click');
await removedCoupon.page.querySelector('[data-coupon-remove]').fire('click');
assert.equal(removedCoupon.page.querySelector('[data-quantity]').disabled, false);
assert.equal(removedCoupon.page.querySelector('[data-discount-row]').hidden, true);
assert.equal(removedCoupon.page.querySelector('[data-total]').textContent, 'GHS 152.99');

const testCoupon = checkoutFixture(() => response({ ...catalog('test'), accepts_coupon: true }));
await tick();
assert.equal(testCoupon.page.querySelector('[data-coupon-section]').hidden, true);

for (const mode of ['test', 'live']) {
  const fixture = checkoutFixture((request) => response(request.body ? initialized(mode) : catalog(mode, 7)));

  await tick();
  assert.equal(fixture.requests[0].url, apiOrigin + path);
  assert.equal(fixture.page.querySelector('[data-payment-mode-notice]').hidden, mode !== 'test');
  assert.equal(fixture.page.querySelector('[data-checkout-layout]').hidden, false);
  assert.equal(fixture.requests.length, 1, 'Loading a catalog does not initialize payment');
  await fixture.review();
  await fixture.form.fire('submit');
  const body = fixture.requests[1].body;

  assert.equal(fixture.requests[1].url, apiOrigin + path + '/initialize');
  assert.equal(body.expected_mode, mode);
  assert.equal(body.settings_version, 7);
  assert.equal(body.turnstile_action, 'devcon26_checkout');
  assert.equal(body.turnstile_token, 'human-check');
  assert.equal(body.purchaser_email, 'ada@example.test');
  assert.deepEqual(body.cart.allocations, [{ kind: 'self' }]);
  assert.deepEqual(fixture.assigned, ['https://checkout.paystack.com/fixture']);
  assert.equal(fixture.page.querySelector('[data-subtotal]').textContent, 'GHS 150.00');
  assert.equal(fixture.page.querySelector('[data-processing-fee]').textContent, 'GHS 2.99');
  assert.equal(fixture.page.querySelector('[data-total]').textContent, 'GHS 152.99');
  assert.equal(fixture.page.querySelector('[data-mobile-total]').textContent, 'GHS 152.99');
  assert.match(fixture.page.querySelector('[data-pay]').firstChild.textContent, /GHS 152\.99/);
  const stored = JSON.parse([...fixture.storage.values()][0]);

  assert.equal(stored.mode, mode);
  assert.equal(stored.flow, 'managed');
  assert.equal(stored.reference, initialized(mode).reference);
}

let activeMode = 'test';
let initializationCount = 0;
const stale = checkoutFixture((request) => {
  if (!request.body) return response(catalog(activeMode, activeMode === 'test' ? 1 : 2));

  initializationCount += 1;
  if (initializationCount === 1) {
    activeMode = 'live';

    return response({ code: 'checkout_settings_changed' }, 409);
  }

  return response(initialized('live'));
});

await tick();
await stale.review();
await stale.form.fire('submit');
assert.equal(initializationCount, 1, 'Stale test settings never silently start a live checkout');
assert.equal(stale.requests.length, 3, 'A stale response only refreshes availability');
assert.equal(stale.steps[0].hidden, false, 'Changed settings return the buyer to ticket review');
assert.match(stale.page.querySelector('[data-payment-mode-notice]').textContent, /settings changed/);
assert.equal(stale.storage.size, 0);
assert.deepEqual(stale.assigned, []);
await tick();
assert.equal(initializationCount, 1, 'Waiting does not resubmit payment');
await stale.form.fire('submit');
await stale.form.fire('submit');
assert.equal(initializationCount, 1, 'Advancing both review steps does not submit payment');
await stale.form.fire('submit');
assert.equal(initializationCount, 2);
assert.equal(stale.requests[3].body.expected_mode, 'live');
assert.equal(stale.requests[3].body.settings_version, 2);
assert.notEqual(stale.requests[1].body.checkout_request_key, stale.requests[3].body.checkout_request_key);
assert.deepEqual(stale.assigned, ['https://checkout.paystack.com/fixture']);


let refreshCalls = 0;
const failedRefresh = checkoutFixture((request) => {
  if (request.body) return response({ code: 'checkout_settings_changed' }, 409);

  refreshCalls += 1;
  if (refreshCalls === 2) return response({ error: 'Temporarily unavailable' }, 503);

  return response(catalog(refreshCalls === 1 ? 'test' : 'live', refreshCalls === 1 ? 1 : 2));
});

await tick();
await failedRefresh.review();
await failedRefresh.form.fire('submit');
assert.equal(failedRefresh.page.querySelector('[data-checkout-layout]').hidden, true);
await failedRefresh.page.querySelector('[data-retry]').fire('click');
await tick();
assert.equal(failedRefresh.steps[0].hidden, false, 'A failed refresh retains the requirement to review after retry');
assert.match(failedRefresh.page.querySelector('[data-payment-mode-notice]').textContent, /settings changed/);
assert.equal(failedRefresh.requests.filter((request) => request.body).length, 1);

let resolvePayment;
let restored = false;
const departed = checkoutFixture((request) => {
  if (!request.body) return response(catalog(restored ? 'live' : 'test', restored ? 2 : 1));

  return new Promise((resolve) => { resolvePayment = resolve; });
});

await tick();
await departed.review();
const pendingSubmit = departed.form.fire('submit');

await tick();
await departed.windowEvents.fire('pagehide');
resolvePayment(response(initialized()));
await pendingSubmit;
assert.deepEqual(departed.assigned, [], 'A late initialization response cannot redirect after page departure');
assert.equal(departed.storage.size, 0);
restored = true;
await departed.windowEvents.fire('pageshow', { persisted: true });
await tick();
assert.equal(departed.steps[0].hidden, false, 'BFCache restoration notices a settings change and requires review');
assert.equal(departed.requests.filter((request) => request.body).length, 1, 'Restoration only refreshes the catalog');


let returnedFixture;
returnedFixture = checkoutFixture((request) => response(request.body ? initialized() : catalog()));
await tick();
await returnedFixture.review();
await returnedFixture.form.fire('submit');
await returnedFixture.windowEvents.fire('pagehide');
await returnedFixture.windowEvents.fire('pageshow', { persisted: true });
await tick();
assert.equal(returnedFixture.page.querySelector('[data-existing-checkout]').hidden, false);
assert.match(returnedFixture.page.querySelector('[data-existing-checkout-link]').href, /#reference=devcon26-managed-test-/);
assert.equal(returnedFixture.requests.filter((request) => request.body).length, 1, 'Returning never initializes a replacement checkout');

let retryCount = 0;
const retry = checkoutFixture((request) => {
  if (!request.body) return response(catalog('live'));

  retryCount += 1;

  return retryCount === 1 ? response({ error: 'Provider temporarily unavailable.' }, 503) : response(initialized('live'));
});

await tick();
await retry.review();
await retry.form.fire('submit');
await retry.form.fire('submit');
assert.equal(retry.requests[1].body.checkout_request_key, retry.requests[2].body.checkout_request_key, 'Unchanged retries retain their idempotency key');
assert.equal(retry.resets(), 1);

for (const unavailable of [
  { mode: 'unavailable' },
  { ...catalog(), settings_version: 0 },
  { ...catalog(), flexible_checkout: { ...catalog().flexible_checkout, mode: 'live' } },
  { ...catalog(), flexible_checkout: { ...catalog().flexible_checkout, fee_rate_basis_points: 0 } },
  { ...catalog(), flexible_checkout: { ...catalog().flexible_checkout, fee_policy: 'organizer_pays_processing' } },
  { ...catalog(), flexible_checkout: { ...catalog().flexible_checkout, fee_rounding: 'floor_minor' } },
  { ...catalog(), payment_providers: [{ key: 'unreviewed-provider' }] },
]) {
  const fixture = checkoutFixture(() => response(unavailable));

  await tick();
  await fixture.review();
  await fixture.form.fire('submit');
  assert.equal(fixture.requests.length, 1);
  assert.equal(fixture.page.querySelector('[data-pay]').disabled, true);
  assert.equal(fixture.page.querySelector('[data-checkout-layout]').hidden, true);
}

for (const invalid of [
  { ...initialized('test'), mode: 'live' },
  { ...initialized('test'), reference: initialized('live').reference },
  { ...initialized('test'), authorization_url: 'https://checkout.paystack.com.attacker.test/fixture' },
  { ...initialized('test'), authorization_url: 'https://user@checkout.paystack.com/fixture' },
  { ...initialized('test'), authorization_url: 'http://checkout.paystack.com/fixture' },
  { ...initialized('test'), ticket_amount_minor: 14999 },
  { ...initialized('test'), processing_fee_minor: 298 },
  { ...initialized('test'), amount_minor: 15298 },
]) {
  const fixture = checkoutFixture((request) => response(request.body ? invalid : catalog()));

  await tick();
  await fixture.review();
  await fixture.form.fire('submit');
  assert.deepEqual(fixture.assigned, []);
  assert.equal(fixture.storage.size, 0);
}

const humanCheck = checkoutFixture(() => response(catalog()));

await tick();
humanCheck.clearChallenge();
await humanCheck.review();
await humanCheck.form.fire('submit');
assert.equal(humanCheck.requests.length, 1, 'A missing human check cannot initialize either payment mode');

function confirmationFixture(reference, mode, options = {}) {
  const root = new Element();
  const requests = [];
  const badgeCalls = [];
  const signals = [];
  const module = { exports: {} };

  root.dataset.checkoutApiOrigin = apiOrigin;
  vm.runInNewContext(confirmationCode, {
    module, URL, URLSearchParams, AbortController, Event, document: {},
    localStorage: { setItem: (key) => signals.push(key) },
    sessionStorage: { getItem: () => options.missingGrant ? null : JSON.stringify({
      reference, checkout_grant: 'scoped-grant', checkout_verifier: verifier,
    }) },
    window: {
      location: { search: '?reference=' + reference, hash: '', pathname: '/devcon26/payment-confirmation/' },
      history: { replaceState() {} }, setTimeout, clearTimeout, addEventListener() {},
      dispatchEvent: (event) => signals.push(event.type),
    },
    fetch: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body) });

      return response({
        mode: options.responseMode ?? mode, status: options.status ?? 'verified', currency: 'GHS', quantity: 1,
        ticket_amount_minor: 15000, processing_fee_minor: 299, amount_paid_minor: 15299,
        card_quantity: options.cardQuantity ?? 1, buyer_grant: 'self-seat-grant',
        ...options.extra,
      }, options.httpStatus ?? 200);
    },
  });
  module.exports.initializeDevcon26PaymentConfirmation(root, (...args) => badgeCalls.push(args));

  return { root, requests, badgeCalls, signals, exports: module.exports };
}

for (const mode of ['test', 'live']) {
  const fixture = confirmationFixture(initialized(mode).reference, mode);

  await tick();
  assert.equal(fixture.requests[0].url, apiOrigin + path + '/verify');
  assert.deepEqual(Object.keys(fixture.requests[0].body).sort(), ['checkout_grant', 'checkout_verifier', 'reference']);
  assert.equal(fixture.root.dataset.paymentState, 'verified');
  assert.deepEqual(fixture.signals, mode === 'live' ? ['devcon26-ticket-counter-refresh', 'devcon26-ticket-counter-refresh'] : []);
  assert.equal(fixture.root.querySelector('[data-payment-mode-notice]').hidden, mode !== 'test');
  assert.equal(fixture.root.querySelector('[data-payment-fee-row]').hidden, false);
  assert.equal(fixture.root.querySelector('[data-payment-fee]').textContent, 'GHS 2.99');
  assert.equal(fixture.badgeCalls.length, 1, 'Both modes can open only their self-scoped badge grant');
  assert.equal(fixture.badgeCalls[0][2], 'self-seat-grant');
  const shown = fixture.exports.devcon26BuyerReference(initialized(mode).reference);

  assert.equal(fixture.exports.devcon26ConfirmationReference('#reference=' + shown), initialized(mode).reference);
}

const communityConfirmation = confirmationFixture(initialized('live').reference, 'live', { cardQuantity: 0 });
await tick();
assert.equal(communityConfirmation.root.dataset.paymentState, 'verified');
assert.deepEqual(communityConfirmation.signals, ['devcon26-ticket-counter-refresh', 'devcon26-ticket-counter-refresh']);
assert.equal(communityConfirmation.badgeCalls.length, 0);

const pendingConfirmation = confirmationFixture(initialized('live').reference, 'live', { status: 'pending' });
await tick();
assert.equal(pendingConfirmation.root.dataset.paymentState, 'pending');
assert.deepEqual(pendingConfirmation.signals, []);


for (const mode of ['test', 'live']) {
  const failed = confirmationFixture(initialized(mode).reference, mode, {
    status: 'failed',
    extra: { payment_observation: { status: 'abandoned', reason: 'customer_cancelled', check_failed: true }, checkout_hold: { status: 'expired' } },
  });

  await tick();
  assert.equal(failed.root.dataset.paymentState, 'failed');
  assert.match(failed.root.querySelector('[data-payment-outcome-detail]').textContent, /cancelled.*out of date.*reservation has expired/);
  assert.equal(failed.root.querySelector('[data-payment-retry]').hidden, false);
  assert.equal(failed.root.querySelector('[data-payment-receipt]').hidden, true);
  assert.equal(failed.badgeCalls.length, 0);
  await failed.root.querySelector('[data-payment-retry]').fire('click');
  await tick();
  assert.deepEqual(failed.requests[1].body, failed.requests[0].body, 'Retry checks the same granted reference');

  const verified = confirmationFixture(initialized(mode).reference, mode, {
    extra: { payment_observation: { status: 'failed', reason: 'declined', check_failed: true }, checkout_hold: { status: 'expired' } },
  });

  await tick();
  assert.equal(verified.root.dataset.paymentState, 'verified');
  assert.equal(verified.root.querySelector('[data-payment-outcome-detail]').hidden, true, 'Verified fulfillment overrides stale observations');

  const refund = confirmationFixture(initialized(mode).reference, mode, {
    status: 'refund_required', extra: { refund_status: 'refunded', payment_observation: { status: 'success' } },
  });

  await tick();
  assert.match(refund.root.querySelector('[data-payment-copy]').textContent, /has been refunded/);
  assert.equal(refund.root.querySelector('[data-payment-receipt]').hidden, true);
  assert.equal(refund.root.querySelector('[data-payment-outcome-detail]').hidden, true);
}

for (const httpStatus of [429, 503]) {
  const unavailable = confirmationFixture(initialized('live').reference, 'live', { httpStatus });

  await tick();
  assert.equal(unavailable.root.dataset.paymentState, 'error');
  assert.equal(unavailable.root.querySelector('[data-payment-retry]').hidden, false);
  assert.equal(unavailable.root.querySelector('[data-payment-receipt]').hidden, true);
  assert.equal(unavailable.badgeCalls.length, 0);
}

const unavailableDetail = confirmationFixture(initialized('live').reference, 'live', {
  httpStatus: 503, extra: { payment_observation: { status: 'success', check_failed: true }, checkout_hold: { status: 'expired' } },
});
await tick();
assert.equal(unavailableDetail.root.dataset.paymentState, 'error');
assert.match(unavailableDetail.root.querySelector('[data-payment-outcome-detail]').textContent, /still being confirmed.*out of date.*reservation has expired/);
assert.equal(unavailableDetail.root.querySelector('[data-payment-receipt]').hidden, true);
assert.equal(unavailableDetail.badgeCalls.length, 0);

const pendingSuccess = confirmationFixture(initialized('live').reference, 'live', {
  status: 'pending', extra: { payment_observation: { status: 'success' } },
});
await tick();
assert.equal(pendingSuccess.root.dataset.paymentState, 'pending');
assert.match(pendingSuccess.root.querySelector('[data-payment-outcome-detail]').textContent, /still being confirmed/);
assert.equal(pendingSuccess.root.querySelector('[data-payment-receipt]').hidden, true);
assert.equal(pendingSuccess.badgeCalls.length, 0);

const unknownMetadata = confirmationFixture(initialized('live').reference, 'live', {
  status: 'pending', extra: { payment_observation: { status: 'unknown-provider-text', reason: '<unsafe>' }, checkout_hold: { status: 'unknown' } },
});
await tick();
assert.equal(unknownMetadata.root.querySelector('[data-payment-outcome-detail]').hidden, true);


for (const options of [{ missingGrant: true }, { responseMode: 'live' }]) {
  const fixture = confirmationFixture(initialized('test').reference, 'test', options);

  await tick();
  assert.equal(fixture.root.dataset.paymentState, options.missingGrant ? 'access_lost' : 'error');
  assert.equal(fixture.root.querySelector('[data-payment-receipt]').hidden, true);
  assert.equal(fixture.badgeCalls.length, 0);
  if (options.missingGrant) {
    assert.equal(fixture.requests.length, 0);
    assert.equal(fixture.root.querySelector('[data-payment-retry]').hidden, true);
  }
}

for (const [reference, verifyPath] of [
  ['devcon26-complete-test-' + 'b'.repeat(32), '/api/public/annual-conference/2026/complete-test-checkout/verify'],
  ['devcon26_' + 'b'.repeat(32), '/api/public/annual-conference/2026/checkout/flexible/verify'],
  ['devcon26-test-' + 'b'.repeat(32), '/api/public/annual-conference/2026/test-checkout/verify'],
]) {
  const fixture = confirmationFixture(reference, reference.startsWith('devcon26_') ? 'live' : 'test');

  await tick();
  assert.equal(fixture.requests[0].url, apiOrigin + verifyPath, 'Existing initialized references retain their verification route');
}

async function accessFixture(hash, claim = false, options = {}) {
  const page = new Element();
  const requests = [];
  const module = { exports: {} };
  const form = page.querySelector('[data-claim-form]');

  page.dataset.apiOrigin = apiOrigin;
  form.querySelector('#claim-name').value = 'Recipient';
  form.querySelector('#claim-email').value = 'recipient@example.test';
  vm.runInNewContext(accessCode, {
    module, URL, URLSearchParams, AbortSignal,
    document: { createElement: (tag) => new Element(tag), createDocumentFragment: () => new Element('fragment') },
    window: { location: { hash }, addEventListener() {} },
    fetch: async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(init.body) });

      if (options.handler) return options.handler(String(url), JSON.parse(init.body));

      return response(claim ? { status: 'claimed', seat_number: 1, delivery_queued: true } : { allocations: [{
        allocation_id: '11111111-1111-1111-1111-111111111111', seat_number: 1, kind: 'self',
        ticket_status: 'issued', claim_status: 'used', can_rotate_claim: false,
      }] });
    },
  });
  if (claim) {
    module.exports.initializeTicketClaim(page);
    await form.fire('submit');
  } else {
    module.exports.initializeTicketManagement(page);
    await tick();
  }

  return { page, form, requests };
}

for (const claim of [false, true]) {
  for (const key of ['key', 'capability']) {
    const fixture = await accessFixture('#' + key + '=' + capability, claim);

    assert.equal(fixture.requests.length, 1, 'Actual emailed and canonical fragment links open');
    assert.equal(fixture.requests[0].body.capability, capability);
  }

  for (const hash of [
    '#capability=' + capability + '&key=' + capability,
    '#capability=' + capability + '&capability=' + capability,
    '#key=' + capability + '&key=' + capability,
    '#capability=' + capability + '&key=' + 'b'.repeat(64),
    '#key=invalid', '',
  ]) {
    const fixture = await accessFixture(hash, claim);

    assert.equal(fixture.requests.length, 0, 'Ambiguous, duplicated, conflicting, or malformed private links fail closed');
  }
}

const config = readFileSync('astro.config.mjs', 'utf8');
const page = readFileSync('src/pages/devcon26/checkout.astro', 'utf8');

assert.ok(!config.includes('WORKERS_CI_BRANCH') && !config.includes('full-test-events-management'));
assert.ok(!page.includes('PUBLIC_DEVCON26_COMPLETE_TEST') && !page.includes('data-complete-test'));
assert.ok(page.includes('data-payment-mode-notice') && page.includes('data-checkout-challenge') && page.includes('data-gift-email-conflict'));

// Multi-ticket wording clarifies whose email belongs where, and Step 2 blocks using the buyer's own email on a gift seat.
{
  const twoTicketInit = {
    ...initialized('live'),
    quantity: 2,
    ticket_amount_minor: 30000,
    processing_fee_minor: 597,
    amount_minor: 30597,
  };
  const giftGuard = checkoutFixture((request) => response(request.body ? twoTicketInit : catalog('live', 9)));

  await tick();
  await giftGuard.page.querySelector('[data-increase]').fire('click');
  const rows = giftGuard.page.querySelector('[data-allocation-list]').children;
  const ticket1Help = rows[0].children[2].textContent;
  const ticket2Choices = rows[1].children[1].children.map((label) => label.children[1].textContent);
  const ticket2Help = rows[1].children[2].textContent;
  const ticket2Label = rows[1].children[3].textContent;
  const ticket2Input = rows[1].children[4];
  const ticket2Note = rows[1].children[5].textContent;

  assert.match(ticket1Help, /enter your own email in the next step/i);
  assert.ok(ticket2Choices.includes('A gift'), 'Gift pill retains the A gift label');
  assert.match(ticket2Help, /Only their email address can claim it/);
  assert.equal(ticket2Label, 'Their email address');
  assert.equal(ticket2Input.placeholder, 'Enter their email address, not yours');
  assert.match(ticket2Note, /Choose Share a link above instead/);

  ticket2Input.value = 'ADA@example.test';
  await ticket2Input.fire('input');
  await giftGuard.next[0].fire('click');

  const conflict = giftGuard.page.querySelector('[data-gift-email-conflict]');

  assert.equal(conflict.hidden, false, 'Step 2 warns immediately when a gift email matches the buyer email');
  assert.match(conflict.children[0].textContent, /Ticket 2 needs the other person’s email address, not yours/);
  await giftGuard.next[1].fire('click');
  assert.equal(giftGuard.steps[2].hidden, true, 'Step 2 blocks advancing to Payment when buyer and gift emails match');
  assert.equal(giftGuard.requests.filter((request) => request.body).length, 0);

  const shareButton = conflict.children[1].children[1];

  await shareButton.fire('click');
  assert.equal(conflict.hidden, true, 'Switching to Share a link clears the conflict warning');
  await giftGuard.next[1].fire('click');
  assert.equal(giftGuard.steps[2].hidden, false, 'Buyer can advance to Payment after switching the ticket to Share a link');
  await giftGuard.form.fire('submit');
  assert.deepEqual(giftGuard.requests[1].body.cart.allocations, [
    { kind: 'self' },
    { kind: 'community_shareable' },
  ]);
  assert.deepEqual(giftGuard.assigned, ['https://checkout.paystack.com/fixture']);

  const distinctGift = checkoutFixture((request) => response(request.body ? twoTicketInit : catalog('live', 9)));

  await tick();
  await distinctGift.page.querySelector('[data-increase]').fire('click');
  const distinctInput = distinctGift.page.querySelector('[data-allocation-list]').children[1].children[4];

  distinctInput.value = 'guest@example.test';
  await distinctInput.fire('input');
  await distinctGift.review();
  assert.equal(distinctGift.page.querySelector('[data-gift-email-conflict]').hidden, true);
  await distinctGift.form.fire('submit');
  assert.deepEqual(distinctGift.requests[1].body.cart.allocations, [
    { kind: 'self' },
    { kind: 'gift', recipient_email: 'guest@example.test' },
  ]);
}

// Claim errors distinguish rate limits and outages from rejected invitations, and manage cards warn before rotating links.
{
  const claimRateLimited = await accessFixture('#capability=' + capability, true, {
    handler: () => response({ error: 'Please wait.' }, 429),
  });
  const claimUnavailable = await accessFixture('#capability=' + capability, true, {
    handler: () => response({ error: 'Temporarily unavailable.' }, 503),
  });
  const claimRejected = await accessFixture('#capability=' + capability, true, {
    handler: () => response({ error: 'Invalid.' }, 404),
  });

  assert.match(claimRateLimited.form.querySelector('[data-access-status]').textContent, /Too many attempts/);
  assert.match(claimUnavailable.form.querySelector('[data-access-status]').textContent, /temporarily unavailable/);
  assert.match(claimRejected.form.querySelector('[data-access-status]').textContent, /exact email address that received the gift email/);

  const manageNotes = await accessFixture('#capability=' + capability, false, {
    handler: () => response({
      allocations: [
        {
          allocation_id: '11111111-1111-1111-1111-111111111111', seat_number: 1, kind: 'community_shareable',
          ticket_status: 'pending', claim_status: 'pending', can_rotate_claim: true,
        },
        {
          allocation_id: '22222222-2222-2222-2222-222222222222', seat_number: 2, kind: 'gift',
          ticket_status: 'pending', claim_status: 'pending', can_rotate_claim: false,
        },
      ],
    }),
  });
  const cards = manageNotes.page.querySelector('[data-management-list]').children;

  assert.match(cards[0].children[2].textContent, /cancels any previous link/);
  assert.match(cards[1].children[2].textContent, /cancels any earlier gift link/);
}

console.log('PASS managed checkout: runtime test/live, stale-settings review without resubmission, bounded retries, fail-closed catalog/redirects, historical callbacks, gift-email safeguards, and actual private email links.');

for (const mode of ['test', 'live']) {
  const fixture = confirmationFixture(initialized(mode).reference, mode, { missingGrant: true });

  await tick();
  assert.equal(fixture.requests.length, 0);
  assert.equal(fixture.root.querySelector('[data-payment-retry]').hidden, true);
  assert.equal(fixture.root.dataset.paymentState, 'access_lost');
  assert.equal(fixture.root.querySelector('[data-checkout-recovery]').hidden, false);
  assert.equal(fixture.root.querySelector('[data-payment-receipt]').hidden, true);
  assert.equal(fixture.root.querySelector('[data-recovery-reference]').textContent, fixture.exports.devcon26BuyerReference(initialized(mode).reference));
  assert.ok(fixture.root.querySelector('[data-recovery-contact]').attributes.get('href').startsWith('mailto:hello@devcongress.org?subject='));
}
console.log('PASS lost-session recovery: no unauthenticated request or useless Retry in either mode.');
