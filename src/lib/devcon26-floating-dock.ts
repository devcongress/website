import { DEFAULT_EMS_API_ORIGIN, fetchDevcon26MerchVisibility } from './devcon26-merch';

const RING_CIRCUMFERENCE = 2 * Math.PI * 15.5;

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
    const showMerch = pastHero
      && merchEnabled
      && !merchSection.hidden
      && merchSection.getBoundingClientRect().top > window.innerHeight * 0.72;

    dock.dataset.visible = pastHero ? 'true' : 'false';
    dock.dataset.showMerch = showMerch ? 'true' : 'false';

    if (pastHero) {
      dock.removeAttribute('aria-hidden');
      topButton.tabIndex = 0;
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

  const loadVisibility = async () => {
    const visible = await fetchDevcon26MerchVisibility(apiOrigin);

    merchEnabled = visible;
    merchSection.hidden = !visible;
    evaluateState();

    if (visible && window.location.hash === '#merch') {
      merchSection.scrollIntoView({
        behavior: reducedMotion.matches ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { void loadVisibility(); }, { once: true });
  } else {
    void loadVisibility();
  }
}
