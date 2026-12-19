import {
  DEFAULT_EMS_API_ORIGIN,
  fetchDevcon26MerchPayload,
  type Devcon26MerchItem,
} from './devcon26-merch';

const RING_CIRCUMFERENCE = 2 * Math.PI * 15.5;

function applyMerchItems(section: HTMLElement, items: readonly Devcon26MerchItem[]): void {
  if (!items.length) return;

  for (const item of items) {
    const card = section.querySelector<HTMLElement>(`[data-merch-item="${CSS.escape(item.id)}"]`);

    if (!card) continue;

    const stage = card.querySelector<HTMLElement>('[data-merch-stage]');
    const photo = card.querySelector<HTMLImageElement>('[data-merch-photo]');
    const placeholder = card.querySelector<SVGElement>('[data-merch-placeholder]');
    const nameEl = card.querySelector<HTMLElement>('[data-merch-name]');
    const descEl = card.querySelector<HTMLElement>('[data-merch-description]');
    const materialEl = card.querySelector<HTMLElement>('[data-merch-material]');
    const detailEl = card.querySelector<HTMLElement>('[data-merch-detail]');

    if (nameEl && item.name) nameEl.textContent = item.name;
    if (descEl && item.description) descEl.textContent = item.description;
    if (materialEl && item.material) materialEl.textContent = item.material;
    if (detailEl && item.detail) detailEl.textContent = item.detail;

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
  let scrollFrame = 0;

  const updateProgress = () => {
    if (!progressRing) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));

    progressRing.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
  };

  const evaluateState = () => {
    const pastHero = !heroInView || (heroSection ? heroSection.getBoundingClientRect().bottom <= 64 : window.scrollY > 420);
    const showMerch = merchEnabled
      && !merchSection.hidden
      && merchSection.getBoundingClientRect().top > window.innerHeight * 0.72;
    const showTop = pastHero;
    const dockVisible = showMerch || showTop;

    dock.dataset.visible = dockVisible ? 'true' : 'false';
    dock.dataset.showMerch = showMerch ? 'true' : 'false';
    dock.dataset.showTop = showTop ? 'true' : 'false';

    if (dockVisible) {
      dock.removeAttribute('aria-hidden');
      topButton.tabIndex = showTop ? 0 : -1;
      merchButton.tabIndex = showMerch ? 0 : -1;
    } else {
      dock.setAttribute('aria-hidden', 'true');
      topButton.tabIndex = -1;
      merchButton.tabIndex = -1;
    }

    updateProgress();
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

  const loadMerch = async () => {
    const payload = await fetchDevcon26MerchPayload(apiOrigin);

    applyMerchItems(merchSection, payload.items);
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
