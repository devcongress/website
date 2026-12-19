import {
  DEFAULT_EMS_API_ORIGIN,
  fetchDevcon26MerchPayload,
  formatMerchCardPrice,
  type Devcon26MerchPayload,
} from './devcon26-merch';

const RING_CIRCUMFERENCE = 2 * Math.PI * 15.5;

function applyMerchItems(section: HTMLElement, payload: Devcon26MerchPayload): void {
  if (!payload.items.length) return;

  for (const item of payload.items) {
    const card = section.querySelector<HTMLElement>(`[data-merch-item="${CSS.escape(item.id)}"]`);

    if (!card) continue;

    const stage = card.querySelector<HTMLElement>('[data-merch-stage]');
    const photo = card.querySelector<HTMLImageElement>('[data-merch-photo]');
    const placeholder = card.querySelector<SVGElement>('[data-merch-placeholder]');
    const nameEl = card.querySelector<HTMLElement>('[data-merch-name]');
    const descEl = card.querySelector<HTMLElement>('[data-merch-description]');
    const materialEl = card.querySelector<HTMLElement>('[data-merch-material]');
    const detailEl = card.querySelector<HTMLElement>('[data-merch-detail]');
    const priceEl = card.querySelector<HTMLElement>('[data-merch-price]');
    const buyEl = card.querySelector<HTMLAnchorElement>('[data-merch-buy]');
    const statusTextEl = card.querySelector<HTMLElement>('[data-merch-status-text]');

    if (nameEl && item.name) nameEl.textContent = item.name;
    if (descEl && item.description) descEl.textContent = item.description;
    if (materialEl && item.material) materialEl.textContent = item.material;
    if (detailEl && item.detail) detailEl.textContent = item.detail;

    const hasPrice = typeof item.priceMinor === 'number' && item.priceMinor > 0;
    const canBuy = Boolean(item.availableForSale && hasPrice && payload.checkoutReady);

    if (priceEl) {
      if (hasPrice) {
        priceEl.textContent = formatMerchCardPrice(item.priceMinor!);
        priceEl.hidden = false;
      } else {
        priceEl.textContent = '';
        priceEl.hidden = true;
      }
    }

    if (buyEl) {
      buyEl.href = `/devcon26/merch/checkout/?item=${encodeURIComponent(item.id)}`;
      buyEl.hidden = !canBuy;
    }

    if (statusTextEl) {
      statusTextEl.textContent = canBuy ? 'Available' : 'In production';
    }

    if (photo && placeholder && stage) {
      if (item.imageUrl) {
        photo.alt = item.name;
        photo.src = item.imageUrl;
        photo.hidden = false;
        placeholder.setAttribute('hidden', '');
        stage.dataset.hasPhoto = 'true';
      } else {
        photo.removeAttribute('src');
        photo.hidden = true;
        placeholder.removeAttribute('hidden');
        delete stage.dataset.hasPhoto;
      }
    }
  }
}

export function initDevcon26MerchAndDock(): void {
  const merchSection = document.querySelector<HTMLElement>('[data-devcon-merch-section]');
  const dock = document.querySelector<HTMLElement>('[data-devcon-floating-dock]');
  const merchButton = dock?.querySelector<HTMLButtonElement>('[data-dock-merch]');
  const topButton = dock?.querySelector<HTMLButtonElement>('[data-dock-top]');
  const progressRing = dock?.querySelector<SVGCircleElement>('[data-dock-progress-ring]');
  const heroSection = document.querySelector<HTMLElement>('.devcon-page .hero');

  if (!merchSection || !dock || !merchButton || !topButton) return;

  const apiOrigin = merchSection.dataset.apiOrigin || DEFAULT_EMS_API_ORIGIN;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let merchEnabled = false;
  let heroInView = true;
  let showMerchState = false;
  let showTopState = false;
  let ready = false;
  let scrollFrame = 0;

  const updateProgress = () => {
    if (!progressRing) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));

    progressRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
  };

  const evaluateState = () => {
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;

    let nextShowTop: boolean;

    if (heroSection) {
      const heroBottom = heroSection.getBoundingClientRect().bottom;

      // Hysteresis deadband (56px vs 112px) prevents jitter on mobile toolbar resize or boundary rests.
      nextShowTop = showTopState
        ? (!heroInView || heroBottom < 112)
        : (!heroInView || heroBottom <= 56);
    } else {
      nextShowTop = showTopState ? window.scrollY > 360 : window.scrollY > 420;
    }

    let nextShowMerch = false;

    if (merchEnabled && !merchSection.hidden) {
      const merchTop = merchSection.getBoundingClientRect().top;

      // Hysteresis deadband (66% vs 78% of viewport height) keeps the Merch <-> Top morph smooth.
      nextShowMerch = showMerchState
        ? merchTop > viewportHeight * 0.66
        : merchTop > viewportHeight * 0.78;
    }

    showTopState = nextShowTop;
    showMerchState = nextShowMerch;

    const dockVisible = nextShowMerch || nextShowTop;
    const visibleStr = dockVisible ? 'true' : 'false';
    const merchStr = nextShowMerch ? 'true' : 'false';
    const topStr = nextShowTop ? 'true' : 'false';

    if (dock.dataset.visible !== visibleStr) dock.dataset.visible = visibleStr;
    if (dock.dataset.showMerch !== merchStr) dock.dataset.showMerch = merchStr;
    if (dock.dataset.showTop !== topStr) dock.dataset.showTop = topStr;

    if (dockVisible) {
      dock.removeAttribute('aria-hidden');
    } else {
      dock.setAttribute('aria-hidden', 'true');
    }

    merchButton.tabIndex = nextShowMerch ? 0 : -1;
    topButton.tabIndex = nextShowTop ? 0 : -1;

    if (nextShowMerch) {
      merchButton.removeAttribute('aria-hidden');
    } else {
      merchButton.setAttribute('aria-hidden', 'true');
    }

    if (nextShowTop) {
      topButton.removeAttribute('aria-hidden');
    } else {
      topButton.setAttribute('aria-hidden', 'true');
    }

    updateProgress();
  };

  const enableTransitions = () => {
    if (ready) return;
    ready = true;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        dock.dataset.ready = 'true';
      });
    });
  };

  const scheduleEvaluate = () => {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      evaluateState();
    });
  };

  if (heroSection && 'IntersectionObserver' in window) {
    const heroObserver = new IntersectionObserver(
      (entries) => {
        heroInView = entries.some((entry) => entry.isIntersecting);
        evaluateState();
      },
      { threshold: 0.05 },
    );

    heroObserver.observe(heroSection);
  } else {
    heroInView = false;
  }

  window.addEventListener('scroll', scheduleEvaluate, { passive: true });
  window.addEventListener('resize', scheduleEvaluate, { passive: true });

  merchButton.addEventListener('click', () => {
    if (merchSection.hidden) return;
    merchSection.scrollIntoView({
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
      block: 'start',
    });
  });

  topButton.addEventListener('click', () => {
    window.scrollTo({
      top: 0,
      behavior: reducedMotion.matches ? 'auto' : 'smooth',
    });
  });

  evaluateState();
  enableTransitions();

  const loadMerch = async () => {
    const payload = await fetchDevcon26MerchPayload(apiOrigin);

    applyMerchItems(merchSection, payload);
    merchEnabled = payload.visible;
    merchSection.hidden = !payload.visible;
    evaluateState();

    if (payload.visible && window.location.hash === '#merch') {
      merchSection.scrollIntoView({
        behavior: reducedMotion.matches ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { void loadMerch(); }, { once: true });
  } else {
    void loadMerch();
  }
}
