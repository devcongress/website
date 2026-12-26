import {
  DEFAULT_EMS_API_ORIGIN,
  MERCH_LAST_REF_SESSION_KEY,
  calculateMerchBreakdown,
  fetchDevcon26MerchPayload,
  formatMerchAmount,
  merchCheckoutInitEndpoint,
  safePaystackCheckoutUrl,
  type Devcon26MerchItem,
  type Devcon26MerchPayload,
} from './devcon26-merch';

const MAX_ITEM_QUANTITY = 10;
const TURNSTILE_ACTION = 'devcon26_merch_checkout';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CartLine {
  item: Devcon26MerchItem;
  quantity: number;
  size: string | null;
}

function defaultSizeForItem(item: Devcon26MerchItem): string | null {
  if (!item.availableSizes.length) return null;
  if (item.availableSizes.includes('M')) return 'M';
  return item.availableSizes[0];
}

function createPlaceholderSvg(kind: 'shirt' | 'tote'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('merch-thumb-svg');

  if (kind === 'tote') {
    const handle = document.createElementNS(ns, 'path');
    handle.setAttribute('d', 'M23 24v-6a9 9 0 0 1 18 0v6');
    handle.setAttribute('stroke', 'currentColor');
    handle.setAttribute('stroke-width', '2');
    handle.setAttribute('stroke-linecap', 'round');

    const body = document.createElementNS(ns, 'rect');
    body.setAttribute('x', '14');
    body.setAttribute('y', '22');
    body.setAttribute('width', '36');
    body.setAttribute('height', '30');
    body.setAttribute('rx', '4');
    body.setAttribute('fill', '#ffffff');
    body.setAttribute('stroke', 'currentColor');
    body.setAttribute('stroke-width', '1.8');

    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', '32');
    dot.setAttribute('cy', '37');
    dot.setAttribute('r', '4');
    dot.setAttribute('fill', '#e8117f');

    svg.append(handle, body, dot);
  } else {
    const shirt = document.createElementNS(ns, 'path');
    shirt.setAttribute('d', 'M23 12 11 19l5 10 6-3v26h20V26l6 3 5-10-12-7c-2 4-5 6-9 6s-7-2-9-6Z');
    shirt.setAttribute('fill', '#ffffff');
    shirt.setAttribute('stroke', 'currentColor');
    shirt.setAttribute('stroke-width', '1.8');
    shirt.setAttribute('stroke-linejoin', 'round');

    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', '32');
    dot.setAttribute('cy', '33');
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', '#e8117f');

    svg.append(shirt, dot);
  }

  return svg;
}

export function initializeMerchCheckout(page: HTMLElement): void {
  const apiOrigin = page.dataset.apiOrigin || DEFAULT_EMS_API_ORIGIN;
  const backLink = page.querySelector<HTMLAnchorElement>('[data-back-link]');
  const leaveModal = document.querySelector<HTMLDialogElement>('[data-leave-modal]');
  const leaveCancelBtns = leaveModal
    ? Array.from(leaveModal.querySelectorAll<HTMLButtonElement>('[data-leave-cancel]'))
    : [];
  const form = page.querySelector<HTMLFormElement>('[data-merch-form]');
  const availability = page.querySelector<HTMLElement>('[data-availability]');
  const availabilityHeading = page.querySelector<HTMLElement>('[data-availability-heading]');
  const availabilityMessage = page.querySelector<HTMLElement>('[data-availability-message]');
  const retryButton = page.querySelector<HTMLButtonElement>('[data-retry]');
  const layout = page.querySelector<HTMLElement>('[data-checkout-layout]');
  const modeNotice = page.querySelector<HTMLElement>('[data-payment-mode-notice]');
  const existingCheckout = page.querySelector<HTMLElement>('[data-existing-checkout]');
  const existingCheckoutLink = page.querySelector<HTMLAnchorElement>('[data-existing-checkout-link]');
  const merchList = page.querySelector<HTMLElement>('[data-merch-list]');
  const merchHeading = page.querySelector<HTMLElement>('[data-merch-heading]');
  const merchSubheading = page.querySelector<HTMLElement>('[data-merch-subheading]');
  const step0Status = page.querySelector<HTMLElement>('[data-step0-status]');
  const step1Status = page.querySelector<HTMLElement>('[data-step1-status]');
  const stepSections = Array.from(page.querySelectorAll<HTMLElement>('[data-checkout-step]'));
  const stepLinks = Array.from(page.querySelectorAll<HTMLButtonElement>('[data-step-link]'));
  const mobileStepName = page.querySelector<HTMLElement>('[data-mobile-step-name]');
  const mobileStepCount = page.querySelector<HTMLElement>('[data-mobile-step-count]');
  const mobileProgressBars = Array.from(page.querySelectorAll<HTMLElement>('.mobile-progress-track i'));
  const nameInput = page.querySelector<HTMLInputElement>('[data-buyer-name]');
  const emailInput = page.querySelector<HTMLInputElement>('[data-buyer-email]');
  const phoneInput = page.querySelector<HTMLInputElement>('[data-buyer-phone]');
  const whatsappSameToggle = page.querySelector<HTMLInputElement>('[data-whatsapp-same]');
  const whatsappField = page.querySelector<HTMLElement>('[data-whatsapp-field]');
  const whatsappInput = page.querySelector<HTMLInputElement>('[data-buyer-whatsapp]');
  const fulfillmentInputs = Array.from(page.querySelectorAll<HTMLInputElement>('[data-fulfillment-method]'));
  const courierNote = page.querySelector<HTMLElement>('[data-courier-note]');
  const pickupLocationEls = Array.from(page.querySelectorAll<HTMLElement>('[data-pickup-location]'));
  const statusEl = page.querySelector<HTMLElement>('[data-status]');
  const payButton = page.querySelector<HTMLButtonElement>('[data-pay]');
  const payLabel = page.querySelector<HTMLElement>('[data-pay-label]');
  const summaryItemsEl = page.querySelector<HTMLElement>('[data-summary-items]');
  const subtotalEl = page.querySelector<HTMLElement>('[data-subtotal]');
  const feeEl = page.querySelector<HTMLElement>('[data-processing-fee]');
  const totalEl = page.querySelector<HTMLElement>('[data-total]');
  const mobileTotalEl = page.querySelector<HTMLElement>('[data-mobile-total]');

  if (
    !form
    || !availability
    || !availabilityHeading
    || !availabilityMessage
    || !retryButton
    || !layout
    || !modeNotice
    || !merchList
    || !nameInput
    || !emailInput
    || !phoneInput
    || !statusEl
    || !payButton
    || !payLabel
    || !summaryItemsEl
    || !subtotalEl
    || !feeEl
    || !totalEl
    || !mobileTotalEl
  ) {
    return;
  }

  let catalog: Devcon26MerchPayload | null = null;
  let lines: CartLine[] = [];
  let singleItemMode = false;
  let currentStep = 0;
  let maxReachedStep = 0;
  let fulfillmentMethod: 'pickup' | 'courier' = 'pickup';
  let busy = false;
  let challengeRendered = false;
  let requestKey: string | undefined;

  const STEP_LABELS = ['Merch', 'Pickup or delivery', 'Payment'] as const;

  fulfillmentInputs.forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      fulfillmentMethod = input.value === 'courier' ? 'courier' : 'pickup';
      if (courierNote) courierNote.hidden = fulfillmentMethod !== 'courier';
      invalidateRequestKey();
    });
  });

  function setStep(next: number): void {
    currentStep = Math.max(0, Math.min(2, next));
    maxReachedStep = Math.max(maxReachedStep, currentStep);

    stepSections.forEach((section) => {
      section.hidden = Number(section.dataset.checkoutStep) !== currentStep;
    });

    stepLinks.forEach((link) => {
      const idx = Number(link.dataset.stepLink);
      link.disabled = idx > maxReachedStep;
      if (idx === currentStep) {
        link.setAttribute('aria-current', 'step');
      } else {
        link.removeAttribute('aria-current');
      }
    });

    if (mobileStepName) mobileStepName.textContent = STEP_LABELS[currentStep];
    if (mobileStepCount) mobileStepCount.textContent = `Step ${currentStep + 1} of 3`;

    mobileProgressBars.forEach((bar, idx) => {
      if (idx === currentStep) bar.dataset.current = 'true';
      else delete bar.dataset.current;
      if (idx < currentStep) bar.dataset.complete = 'true';
      else delete bar.dataset.complete;
    });

    if (currentStep === 2) {
      renderTurnstile();
    }
  }

  function validateStep0(): boolean {
    if (selectedLines().length === 0) {
      if (step0Status) {
        step0Status.textContent = 'Select at least one item before continuing.';
        step0Status.hidden = false;
      }
      return false;
    }

    if (step0Status) step0Status.hidden = true;
    return true;
  }

  function validateStep1(): boolean {
    const buyerName = nameInput.value.trim();
    const buyerEmail = emailInput.value.trim().toLowerCase();
    const buyerPhone = phoneInput.value.trim();
    const useSameWhatsapp = whatsappSameToggle ? whatsappSameToggle.checked : true;
    const buyerWhatsapp = useSameWhatsapp ? buyerPhone : (whatsappInput?.value.trim() ?? '');

    if (buyerName.length < 2) {
      if (step1Status) {
        step1Status.textContent = 'Enter your full name for venue pickup.';
        step1Status.hidden = false;
      }
      nameInput.focus();
      return false;
    }

    if (!EMAIL_PATTERN.test(buyerEmail)) {
      if (step1Status) {
        step1Status.textContent = 'Enter a valid email address for your receipt and pickup code.';
        step1Status.hidden = false;
      }
      emailInput.focus();
      return false;
    }

    if (buyerPhone.length < 7) {
      if (step1Status) {
        step1Status.textContent = 'Enter a valid phone number so we can reach you at the merch desk if needed.';
        step1Status.hidden = false;
      }
      phoneInput.focus();
      return false;
    }

    if (!useSameWhatsapp && buyerWhatsapp.length < 7) {
      if (step1Status) {
        step1Status.textContent = 'Enter a valid WhatsApp number, or check “Same number for WhatsApp”.';
        step1Status.hidden = false;
      }
      whatsappInput?.focus();
      return false;
    }

    if (step1Status) step1Status.hidden = true;
    return true;
  }

  stepLinks.forEach((link) => {
    link.addEventListener('click', () => {
      const target = Number(link.dataset.stepLink);
      if (target <= maxReachedStep) setStep(target);
    });
  });

  page.querySelectorAll<HTMLButtonElement>('[data-step-next]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = Number(btn.dataset.stepNext);
      if (target === 1 && !validateStep0()) return;
      if (target === 2 && (!validateStep0() || !validateStep1())) return;
      setStep(target);
    });
  });

  page.querySelectorAll<HTMLButtonElement>('[data-step-back]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setStep(Number(btn.dataset.stepBack));
    });
  });

  function invalidateRequestKey(): void {
    requestKey = undefined;
  }

  function showExistingCheckoutBanner(): void {
    if (!existingCheckout || !existingCheckoutLink) return;

    try {
      const ref = sessionStorage.getItem(MERCH_LAST_REF_SESSION_KEY)?.trim() ?? '';

      if (ref) {
        existingCheckoutLink.href = `/devcon26/merch/confirmation/?reference=${encodeURIComponent(ref)}`;
        existingCheckout.hidden = false;
      } else {
        existingCheckout.hidden = true;
      }
    } catch {
      existingCheckout.hidden = true;
    }
  }

  function renderTurnstile(): void {
    if (challengeRendered || layout.hidden || currentStep !== 2) return;

    const container = page.querySelector<HTMLElement>('[data-checkout-challenge]');
    const turnstile = (window as unknown as {
      turnstile?: { render: (el: HTMLElement, options: { sitekey: string; action: string }) => string };
    }).turnstile;

    if (!container || !turnstile || !container.dataset.sitekey) return;

    turnstile.render(container, {
      sitekey: container.dataset.sitekey,
      action: TURNSTILE_ACTION,
    });
    challengeRendered = true;
  }

  document.querySelector('script[src*="challenges.cloudflare.com/turnstile/"]')
    ?.addEventListener('load', renderTurnstile);

  function selectedLines(): CartLine[] {
    return lines.filter((line) => line.quantity > 0 && typeof line.item.priceMinor === 'number' && line.item.priceMinor > 0);
  }

  function updateSummary(): void {
    const active = selectedLines();
    const subtotalMinor = active.reduce((sum, line) => sum + (line.item.priceMinor! * line.quantity), 0);
    const feeBps = catalog?.processingFeeRateBasisPoints ?? 195;
    const breakdown = calculateMerchBreakdown(subtotalMinor, feeBps);

    summaryItemsEl.replaceChildren();

    if (!active.length) {
      const empty = document.createElement('li');
      empty.className = 'merch-summary-empty';
      empty.textContent = 'Select at least one item to continue.';
      summaryItemsEl.append(empty);
    } else {
      for (const line of active) {
        const li = document.createElement('li');
        li.className = 'merch-summary-line';

        const meta = document.createElement('div');
        meta.className = 'merch-summary-line-meta';

        const title = document.createElement('span');
        title.className = 'merch-summary-line-name';
        title.textContent = line.item.name;

        const detail = document.createElement('span');
        detail.className = 'merch-summary-line-detail';
        detail.textContent = line.size
          ? `Size ${line.size} · Qty ${line.quantity}`
          : `One size · Qty ${line.quantity}`;

        meta.append(title, detail);

        const amount = document.createElement('span');
        amount.className = 'merch-summary-line-amount';
        amount.textContent = formatMerchAmount(line.item.priceMinor! * line.quantity);

        li.append(meta, amount);
        summaryItemsEl.append(li);
      }
    }

    if (subtotalMinor > 0) {
      subtotalEl.textContent = formatMerchAmount(subtotalMinor);
      feeEl.textContent = formatMerchAmount(breakdown.processingFeeMinor);
      totalEl.textContent = formatMerchAmount(breakdown.totalMinor);
      mobileTotalEl.textContent = formatMerchAmount(breakdown.totalMinor);
      payLabel.textContent = catalog?.paymentMode === 'test'
        ? `Pay ${formatMerchAmount(breakdown.totalMinor)} (Test) `
        : `Pay ${formatMerchAmount(breakdown.totalMinor)} with Paystack `;
    } else {
      subtotalEl.textContent = '—';
      feeEl.textContent = '—';
      totalEl.textContent = '—';
      mobileTotalEl.textContent = '—';
      payLabel.textContent = 'Select an item to pay ';
    }

    payButton.disabled = busy || !catalog?.checkoutReady || subtotalMinor <= 0;
  }

  function renderCatalogItems(): void {
    const fragment = document.createDocumentFragment();

    lines.forEach((line, index) => {
      const row = document.createElement('div');
      row.className = 'merch-item-row';
      row.dataset.selected = line.quantity > 0 ? 'true' : 'false';

      const thumb = document.createElement('div');
      thumb.className = 'merch-item-thumb';

      if (line.item.imageUrl) {
        const img = document.createElement('img');
        img.src = line.item.imageUrl;
        img.alt = line.item.name;
        img.loading = 'lazy';
        img.decoding = 'async';
        thumb.append(img);
      } else {
        thumb.append(createPlaceholderSvg(line.item.kind));
      }

      const content = document.createElement('div');
      content.className = 'merch-item-content';

      const top = document.createElement('div');
      top.className = 'merch-item-top';

      const heading = document.createElement('div');
      heading.className = 'merch-item-heading';

      const title = document.createElement('h3');
      title.textContent = line.item.name;

      const meta = document.createElement('p');
      meta.className = 'merch-item-meta';
      meta.textContent = [line.item.material, formatMerchAmount(line.item.priceMinor!)].filter(Boolean).join(' · ');

      heading.append(title, meta);

      const qtyControl = document.createElement('div');
      qtyControl.className = 'quantity-control merch-qty-control';

      const minQty = singleItemMode ? 1 : 0;
      const dec = document.createElement('button');
      dec.type = 'button';
      dec.textContent = '−';
      dec.setAttribute('aria-label', `Decrease quantity for ${line.item.name}`);
      dec.disabled = busy || line.quantity <= minQty;
      dec.addEventListener('click', () => {
        if (busy || lines[index].quantity <= minQty) return;
        lines[index].quantity -= 1;
        invalidateRequestKey();
        renderCatalogItems();
        updateSummary();
      });

      const qtyOut = document.createElement('output');
      qtyOut.className = 'merch-qty-value';
      qtyOut.textContent = String(line.quantity);
      qtyOut.setAttribute('aria-label', `Quantity for ${line.item.name}`);

      const inc = document.createElement('button');
      inc.type = 'button';
      inc.textContent = '+';
      inc.setAttribute('aria-label', `Increase quantity for ${line.item.name}`);
      inc.disabled = busy || line.quantity >= MAX_ITEM_QUANTITY;
      inc.addEventListener('click', () => {
        if (busy || lines[index].quantity >= MAX_ITEM_QUANTITY) return;
        lines[index].quantity += 1;
        invalidateRequestKey();
        renderCatalogItems();
        updateSummary();
      });

      qtyControl.append(dec, qtyOut, inc);
      top.append(heading, qtyControl);
      content.append(top);

      const sizeRow = document.createElement('div');
      sizeRow.className = 'merch-size-row';

      if (line.item.availableSizes.length > 0) {
        const sizeLabel = document.createElement('span');
        sizeLabel.className = 'merch-size-label';
        sizeLabel.textContent = 'Size';

        const pillGroup = document.createElement('div');
        pillGroup.className = 'merch-size-pills';
        pillGroup.setAttribute('role', 'group');
        pillGroup.setAttribute('aria-label', `Size for ${line.item.name}`);

        for (const size of line.item.availableSizes) {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'merch-size-pill';
          pill.textContent = size;
          pill.setAttribute('aria-pressed', line.size === size ? 'true' : 'false');
          pill.disabled = busy;
          pill.addEventListener('click', () => {
            if (busy) return;
            lines[index].size = size;
            if (lines[index].quantity === 0) {
              lines[index].quantity = 1;
            }
            invalidateRequestKey();
            renderCatalogItems();
            updateSummary();
          });
          pillGroup.append(pill);
        }

        sizeRow.append(sizeLabel, pillGroup);
      } else {
        const oneSize = document.createElement('span');
        oneSize.className = 'merch-one-size';
        oneSize.textContent = 'One size';
        sizeRow.append(oneSize);
      }

      content.append(sizeRow);
      row.append(thumb, content);
      fragment.append(row);
    });

    merchList.replaceChildren(fragment);
  }

  function setFormDisabled(disabled: boolean): void {
    nameInput.disabled = disabled;
    emailInput.disabled = disabled;
    phoneInput.disabled = disabled;
    if (whatsappSameToggle) whatsappSameToggle.disabled = disabled;
    if (whatsappInput) whatsappInput.disabled = disabled || Boolean(whatsappSameToggle?.checked);
    payButton.disabled = disabled || selectedLines().length === 0;
  }

  async function loadCatalog(): Promise<void> {
    catalog = null;
    lines = [];
    layout.hidden = true;
    modeNotice.hidden = true;
    availability.hidden = false;
    retryButton.hidden = true;
    availabilityHeading.textContent = 'Loading merch catalog…';
    availabilityMessage.textContent = 'We’re checking available sizes, pricing, and checkout status.';

    const payload = await fetchDevcon26MerchPayload(apiOrigin);
    const sellable = payload.items.filter(
      (item) => item.availableForSale && typeof item.priceMinor === 'number' && item.priceMinor > 0,
    );

    if (!payload.checkoutReady || !sellable.length) {
      availabilityHeading.textContent = 'Merch checkout is not open right now';
      availabilityMessage.textContent = 'DevCon26 merch orders will open here once pricing and availability are live.';
      retryButton.hidden = false;
      return;
    }

    catalog = payload;

    pickupLocationEls.forEach((el) => {
      el.textContent = payload.pickupLocation;
    });

    const requestedId = new URLSearchParams(window.location.search).get('item')?.trim() ?? '';
    const requestedItem = requestedId ? sellable.find((item) => item.id === requestedId) : undefined;

    singleItemMode = Boolean(requestedItem);

    if (requestedItem) {
      lines = [{
        item: requestedItem,
        quantity: 1,
        size: defaultSizeForItem(requestedItem),
      }];
      if (merchHeading) merchHeading.textContent = requestedItem.name;
      if (merchSubheading) {
        merchSubheading.textContent = requestedItem.availableSizes.length > 0
          ? `Choose your size and quantity. Pickup at ${payload.pickupLocation} or buyer-arranged courier.`
          : `Choose your quantity. Pickup at ${payload.pickupLocation} or buyer-arranged courier.`;
      }
    } else {
      lines = sellable.map((item, idx) => ({
        item,
        quantity: idx === 0 ? 1 : 0,
        size: defaultSizeForItem(item),
      }));
      if (merchHeading) merchHeading.textContent = 'Choose your merch';
      if (merchSubheading) {
        merchSubheading.textContent = `Select quantities and sizes. Pickup at ${payload.pickupLocation} or buyer-arranged courier.`;
      }
    }

    if (payload.paymentMode === 'test') {
      modeNotice.textContent = 'Test checkout — no money will be charged. Test merch orders are for verification only.';
      modeNotice.hidden = false;
    } else {
      modeNotice.hidden = true;
    }

    availability.hidden = true;
    layout.hidden = false;
    setFormDisabled(false);
    statusEl.textContent = 'Complete the human check below, then continue to Paystack.';
    renderCatalogItems();
    updateSummary();
    setStep(0);
  }

  nameInput.addEventListener('input', invalidateRequestKey);
  emailInput.addEventListener('input', invalidateRequestKey);
  phoneInput.addEventListener('input', invalidateRequestKey);
  whatsappInput?.addEventListener('input', invalidateRequestKey);
  whatsappSameToggle?.addEventListener('change', () => {
    const same = whatsappSameToggle.checked;

    if (whatsappField) whatsappField.hidden = same;
    if (whatsappInput) {
      whatsappInput.disabled = busy || same;
      whatsappInput.required = !same;
      if (!same) whatsappInput.focus();
    }
    invalidateRequestKey();
  });

  retryButton.addEventListener('click', () => {
    void loadCatalog();
  });

  if (backLink && leaveModal) {
    backLink.addEventListener('click', (event) => {
      if (layout.hidden || busy) return;
      if (typeof leaveModal.showModal !== 'function') return;
      event.preventDefault();
      leaveModal.showModal();
    });

    leaveCancelBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        leaveModal.close();
      });
    });

    leaveModal.addEventListener('click', (event) => {
      if (event.target === leaveModal) leaveModal.close();
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!catalog || busy) return;

    const active = selectedLines();

    if (!active.length) {
      statusEl.textContent = 'Choose at least one merch item before paying.';
      return;
    }

    const buyerName = nameInput.value.trim();
    const buyerEmail = emailInput.value.trim().toLowerCase();
    const buyerPhone = phoneInput.value.trim();
    const useSameWhatsapp = whatsappSameToggle ? whatsappSameToggle.checked : true;
    const buyerWhatsapp = useSameWhatsapp ? buyerPhone : (whatsappInput?.value.trim() ?? '');

    if (buyerName.length < 2) {
      statusEl.textContent = 'Enter your full name for venue pickup.';
      nameInput.focus();
      return;
    }

    if (!EMAIL_PATTERN.test(buyerEmail)) {
      statusEl.textContent = 'Enter a valid email address for your receipt and pickup code.';
      emailInput.focus();
      return;
    }

    if (buyerPhone.length < 7) {
      statusEl.textContent = 'Enter a valid phone number so we can reach you at the merch desk if needed.';
      phoneInput.focus();
      return;
    }

    const challengeToken = String(new FormData(form).get('cf-turnstile-response') ?? '').trim();

    if (!challengeToken) {
      statusEl.textContent = 'Please complete the human check before continuing.';
      return;
    }

    const endpoint = merchCheckoutInitEndpoint(apiOrigin, window.location.origin);

    if (!endpoint) {
      statusEl.textContent = 'Merch checkout endpoint is unavailable.';
      return;
    }

    busy = true;
    requestKey ||= crypto.randomUUID();
    setFormDisabled(true);
    renderCatalogItems();
    statusEl.textContent = 'Opening secure Paystack checkout…';

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          checkout_request_key: requestKey,
          expected_mode: catalog.paymentMode,
          turnstile_token: challengeToken,
          turnstile_action: TURNSTILE_ACTION,
          buyer_name: buyerName,
          buyer_email: buyerEmail,
          buyer_phone: buyerPhone,
          ...(useSameWhatsapp ? {} : { buyer_whatsapp: buyerWhatsapp }),
          fulfillment_method: fulfillmentMethod,
          items: active.map((line) => ({
            item_id: line.item.id,
            size: line.size,
            quantity: line.quantity,
          })),
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const payload: unknown = await response.json().catch(() => null);
      const data = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? payload as Record<string, unknown>
        : null;

      if (!response.ok) {
        const message = typeof data?.error === 'string' && data.error.trim() && data.error.length <= 500
          ? data.error.trim()
          : 'Could not start merch checkout. Please try again.';
        throw new Error(message);
      }

      const reference = typeof data?.reference === 'string' ? data.reference.trim() : '';
      const destination = safePaystackCheckoutUrl(data?.authorization_url);

      if (!reference || !destination) {
        throw new Error('Payment destination could not be verified. Please try again.');
      }

      try {
        sessionStorage.setItem(MERCH_LAST_REF_SESSION_KEY, reference);
      } catch {
        // Ignore storage errors in private browsing modes.
      }

      window.location.assign(destination.href);
    } catch (error) {
      busy = false;
      setFormDisabled(false);
      renderCatalogItems();
      updateSummary();
      (window as unknown as { turnstile?: { reset: () => void } }).turnstile?.reset();
      statusEl.textContent = error instanceof Error && error.message
        ? error.message
        : 'Checkout could not start. Please try again.';
    }
  });

  window.addEventListener('pageshow', (event) => {
    showExistingCheckoutBanner();
    if (event.persisted) {
      busy = false;
      setFormDisabled(false);
      renderCatalogItems();
      updateSummary();
      (window as unknown as { turnstile?: { reset: () => void } }).turnstile?.reset();
    }
  });

  showExistingCheckoutBanner();
  void loadCatalog();
}
