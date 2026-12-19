import {
  DEFAULT_EMS_API_ORIGIN,
  MERCH_LAST_REF_SESSION_KEY,
  formatMerchAmount,
  merchCheckoutVerifyEndpoint,
  type MerchPaymentMode,
} from './devcon26-merch';

const MAX_AUTO_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_500;

interface VerifiedMerchItem {
  item_id: string;
  item_name: string;
  kind: 'shirt' | 'tote';
  size: string | null;
  quantity: number;
  unit_price_minor: number;
  line_total_minor: number;
}

interface VerifiedMerchOrder {
  status: 'paid' | 'pending' | 'failed';
  reference: string;
  pickup_code: string | null;
  payment_mode: MerchPaymentMode;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  subtotal_minor: number;
  processing_fee_minor: number;
  total_minor: number;
  currency: 'GHS';
  paid_at: string | null;
  email_sent: boolean;
  items: VerifiedMerchItem[];
}

function parseVerifyResponse(value: unknown): VerifiedMerchOrder | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const data = value as Record<string, unknown>;
  const status = data.status;

  if (status !== 'paid' && status !== 'pending' && status !== 'failed') return null;

  const reference = typeof data.reference === 'string' ? data.reference.trim() : '';

  if (!reference) return null;

  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: VerifiedMerchItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const itemId = typeof item.item_id === 'string' ? item.item_id.trim() : '';
    const itemName = typeof item.item_name === 'string' ? item.item_name.trim() : '';
    const kind = item.kind === 'tote' ? 'tote' : 'shirt';
    const size = typeof item.size === 'string' && item.size.trim() ? item.size.trim() : null;
    const quantity = Number.isSafeInteger(item.quantity) && (item.quantity as number) > 0 ? (item.quantity as number) : 0;
    const unitPrice = Number.isSafeInteger(item.unit_price_minor) && (item.unit_price_minor as number) >= 0 ? (item.unit_price_minor as number) : 0;
    const lineTotal = Number.isSafeInteger(item.line_total_minor) && (item.line_total_minor as number) >= 0 ? (item.line_total_minor as number) : unitPrice * quantity;

    if (!itemName || quantity <= 0) continue;

    items.push({
      item_id: itemId,
      item_name: itemName,
      kind,
      size,
      quantity,
      unit_price_minor: unitPrice,
      line_total_minor: lineTotal,
    });
  }

  return {
    status,
    reference,
    pickup_code: typeof data.pickup_code === 'string' && data.pickup_code.trim() ? data.pickup_code.trim() : null,
    payment_mode: data.payment_mode === 'live' ? 'live' : 'test',
    buyer_name: typeof data.buyer_name === 'string' ? data.buyer_name.trim() : '',
    buyer_email: typeof data.buyer_email === 'string' ? data.buyer_email.trim() : '',
    buyer_phone: typeof data.buyer_phone === 'string' ? data.buyer_phone.trim() : '',
    subtotal_minor: Number.isSafeInteger(data.subtotal_minor) ? (data.subtotal_minor as number) : 0,
    processing_fee_minor: Number.isSafeInteger(data.processing_fee_minor) ? (data.processing_fee_minor as number) : 0,
    total_minor: Number.isSafeInteger(data.total_minor) ? (data.total_minor as number) : 0,
    currency: 'GHS',
    paid_at: typeof data.paid_at === 'string' && data.paid_at.trim() ? data.paid_at.trim() : null,
    email_sent: data.email_sent === true,
    items,
  };
}

function resolveReference(): string {
  const params = new URLSearchParams(window.location.search);
  const queryRef = (params.get('reference') ?? params.get('trxref') ?? '').trim();

  if (queryRef) return queryRef;

  try {
    return sessionStorage.getItem(MERCH_LAST_REF_SESSION_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function initializeMerchConfirmation(page: HTMLElement): void {
  const apiOrigin = page.dataset.apiOrigin || DEFAULT_EMS_API_ORIGIN;
  const modeNotice = page.querySelector<HTMLElement>('[data-payment-mode-notice]');
  const loadingCard = page.querySelector<HTMLElement>('[data-state-loading]');
  const loadingCopy = page.querySelector<HTMLElement>('[data-loading-copy]');
  const receiptView = page.querySelector<HTMLElement>('[data-state-paid]');
  const pendingCard = page.querySelector<HTMLElement>('[data-state-pending]');
  const pendingRefEl = page.querySelector<HTMLElement>('[data-pending-reference]');
  const pendingRetryButton = page.querySelector<HTMLButtonElement>('[data-pending-retry]');
  const errorCard = page.querySelector<HTMLElement>('[data-state-error]');
  const errorHeading = page.querySelector<HTMLElement>('[data-error-heading]');
  const errorCopy = page.querySelector<HTMLElement>('[data-error-copy]');
  const errorRefRow = page.querySelector<HTMLElement>('[data-error-ref-row]');
  const errorRefEl = page.querySelector<HTMLElement>('[data-error-reference]');
  const pickupCodeEl = page.querySelector<HTMLElement>('[data-pickup-code]');
  const receiptRefEl = page.querySelector<HTMLElement>('[data-receipt-reference]');
  const buyerNameEl = page.querySelector<HTMLElement>('[data-buyer-name]');
  const buyerEmailEl = page.querySelector<HTMLElement>('[data-buyer-email]');
  const buyerPhoneEl = page.querySelector<HTMLElement>('[data-buyer-phone]');
  const itemsListEl = page.querySelector<HTMLElement>('[data-receipt-items]');
  const subtotalEl = page.querySelector<HTMLElement>('[data-receipt-subtotal]');
  const feeEl = page.querySelector<HTMLElement>('[data-receipt-fee]');
  const totalEl = page.querySelector<HTMLElement>('[data-receipt-total]');
  const emailNoteEl = page.querySelector<HTMLElement>('[data-email-note]');

  if (
    !modeNotice
    || !loadingCard
    || !loadingCopy
    || !receiptView
    || !pendingCard
    || !pendingRefEl
    || !pendingRetryButton
    || !errorCard
    || !errorHeading
    || !errorCopy
    || !errorRefRow
    || !errorRefEl
    || !pickupCodeEl
    || !receiptRefEl
    || !buyerNameEl
    || !buyerEmailEl
    || !buyerPhoneEl
    || !itemsListEl
    || !subtotalEl
    || !feeEl
    || !totalEl
    || !emailNoteEl
  ) {
    return;
  }

  const reference = resolveReference();
  let timerId = 0;

  function showOnly(target: 'loading' | 'paid' | 'pending' | 'error'): void {
    loadingCard.hidden = target !== 'loading';
    receiptView.hidden = target !== 'paid';
    pendingCard.hidden = target !== 'pending';
    errorCard.hidden = target !== 'error';
  }

  function showError(heading: string, message: string, ref = reference): void {
    errorHeading.textContent = heading;
    errorCopy.textContent = message;

    if (ref) {
      errorRefEl.textContent = ref;
      errorRefRow.hidden = false;
    } else {
      errorRefRow.hidden = true;
    }

    showOnly('error');
  }

  function renderPaidReceipt(order: VerifiedMerchOrder): void {
    try {
      const stored = sessionStorage.getItem(MERCH_LAST_REF_SESSION_KEY)?.trim();

      if (stored === order.reference) {
        sessionStorage.removeItem(MERCH_LAST_REF_SESSION_KEY);
      }
    } catch {
      // Ignore storage errors.
    }

    if (order.payment_mode === 'test') {
      modeNotice.textContent = 'Test order — no real money was charged. This receipt is for verification only.';
      modeNotice.hidden = false;
    } else {
      modeNotice.hidden = true;
    }

    pickupCodeEl.textContent = order.pickup_code || order.reference;
    receiptRefEl.textContent = order.reference;
    buyerNameEl.textContent = order.buyer_name || '—';
    buyerEmailEl.textContent = order.buyer_email || '—';
    buyerPhoneEl.textContent = order.buyer_phone || '—';

    const fragment = document.createDocumentFragment();

    for (const item of order.items) {
      const li = document.createElement('li');
      li.className = 'merch-receipt-item';

      const meta = document.createElement('div');
      meta.className = 'merch-receipt-item-meta';

      const name = document.createElement('span');
      name.className = 'merch-receipt-item-name';
      name.textContent = item.item_name;

      const detail = document.createElement('span');
      detail.className = 'merch-receipt-item-detail';
      detail.textContent = item.size
        ? `Size ${item.size} · Qty ${item.quantity}`
        : `One size · Qty ${item.quantity}`;

      meta.append(name, detail);

      const total = document.createElement('span');
      total.className = 'merch-receipt-item-total';
      total.textContent = formatMerchAmount(item.line_total_minor);

      li.append(meta, total);
      fragment.append(li);
    }

    itemsListEl.replaceChildren(fragment);
    subtotalEl.textContent = formatMerchAmount(order.subtotal_minor);
    feeEl.textContent = formatMerchAmount(order.processing_fee_minor);
    totalEl.textContent = formatMerchAmount(order.total_minor);

    if (order.buyer_email) {
      emailNoteEl.textContent = order.email_sent
        ? `A confirmation email with your pickup code has been sent to ${order.buyer_email}.`
        : `Your receipt and pickup code will be sent to ${order.buyer_email}. Save your pickup code above just in case.`;
    } else {
      emailNoteEl.textContent = 'Save or screenshot your pickup code above for collection at the venue.';
    }

    showOnly('paid');
  }

  async function verifyOrder(attempt: number): Promise<void> {
    window.clearTimeout(timerId);

    if (!reference) {
      showError(
        'No merch order reference found',
        'We could not find a payment reference in this link. If you already paid, check your email for your pickup code or contact events@devcongress.org.',
        '',
      );
      return;
    }

    const endpoint = merchCheckoutVerifyEndpoint(apiOrigin, window.location.origin);

    if (!endpoint) {
      showError(
        'Verification service unavailable',
        'We could not reach the merch verification service right now. Please try again shortly or email events@devcongress.org.',
      );
      return;
    }

    showOnly('loading');
    loadingCopy.textContent = attempt > 1
      ? `Still confirming your payment with Paystack (attempt ${attempt} of ${MAX_AUTO_ATTEMPTS})…`
      : 'Just a moment while we confirm your payment with Paystack.';

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ reference }),
        signal: AbortSignal.timeout(15_000),
      });

      const payload: unknown = await response.json().catch(() => null);

      if (response.status === 404) {
        showError(
          'Merch order not found',
          'We could not find an order matching this payment reference. If you believe you were charged, email events@devcongress.org with the reference below.',
        );
        return;
      }

      const parsed = parseVerifyResponse(payload);

      if (!response.ok || !parsed) {
        const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : 'We could not verify this merch payment right now. Please try again or contact events@devcongress.org.';
        showError('Unable to verify payment', message);
        return;
      }

      if (parsed.status === 'paid') {
        renderPaidReceipt(parsed);
        return;
      }

      if (parsed.status === 'pending') {
        if (attempt < MAX_AUTO_ATTEMPTS) {
          timerId = window.setTimeout(() => {
            void verifyOrder(attempt + 1);
          }, RETRY_DELAY_MS);
          return;
        }

        if (parsed.payment_mode === 'test') {
          modeNotice.textContent = 'Test order — no real money was charged.';
          modeNotice.hidden = false;
        }

        pendingRefEl.textContent = parsed.reference;
        showOnly('pending');
        return;
      }

      showError(
        'Payment was not completed',
        'Paystack reported that this payment did not succeed. No merch order was confirmed. You can try checking out again, or contact events@devcongress.org if you were charged.',
        parsed.reference,
      );
    } catch {
      showError(
        'Unable to verify payment',
        'A network error interrupted verification. Please refresh this page in a moment or email events@devcongress.org with your reference.',
      );
    }
  }

  pendingRetryButton.addEventListener('click', () => {
    void verifyOrder(1);
  });

  window.addEventListener('pagehide', () => {
    window.clearTimeout(timerId);
  });

  void verifyOrder(1);
}
